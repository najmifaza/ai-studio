import { Router } from 'express';
import { eq, and, gt, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { users, sessions, loginAttempts } from '../../db/schema.ts';
import { AppError, sendError } from '../errors.ts';
import { generateSessionToken, hashPassword, hashToken, verifyPassword } from '../security.ts';
import { registerSchema, loginSchema } from '../validation.ts';
import { evaluateLoginRateLimit, LOGIN_WINDOW_MS } from '../rateLimit.ts';
import {
  getCookieOptions,
  requireAuth,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  type AuthedRequest,
} from '../middleware.ts';
import { DEMO_ACCOUNTS, DEFAULT_DEMO_PASSWORD, ensureSeedData } from '../seedData.ts';

export const authRouter = Router();

async function createSessionForUser(userId: string) {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
  });

  return { token, expiresAt };
}

authRouter.get('/demo-accounts', async (_req, res) => {
  try {
    // Ensure demo accounts exist on first boot lazily (never via startup probe)
    await ensureSeedData();
    res.json({
      accounts: DEMO_ACCOUNTS.map((a) => ({
        nama: a.nama,
        email: a.email,
        role: a.role,
        avatarUrl: a.avatarUrl,
      })),
      demoPasswordHint: DEFAULT_DEMO_PASSWORD,
    });
  } catch (err) {
    sendError(res, err);
  }
});

authRouter.post('/register', async (req, res) => {
  try {
    await ensureSeedData();
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Data pendaftaran tidak valid.',
      );
    }

    const { nama, email, password } = parsed.data;
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      throw new AppError(409, 'CONFLICT', 'Email sudah terdaftar. Silakan gunakan email lain atau masuk.');
    }

    const passwordHash = await hashPassword(password);
    const [created] = await db
      .insert(users)
      .values({
        nama,
        email,
        passwordHash,
      })
      .returning({
        id: users.id,
        nama: users.nama,
        email: users.email,
        avatarUrl: users.avatarUrl,
      });

    const { token } = await createSessionForUser(created.id);
    res.cookie(SESSION_COOKIE_NAME, token, getCookieOptions());
    res.status(201).json({ user: created });
  } catch (err: unknown) {
    // Handle concurrent unique constraint violation cleanly
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === '23505'
    ) {
      sendError(
        res,
        new AppError(409, 'CONFLICT', 'Email sudah terdaftar. Silakan gunakan email lain atau masuk.'),
      );
      return;
    }
    sendError(res, err);
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    await ensureSeedData();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Email dan kata sandi wajib diisi dengan benar.',
      );
    }

    const { email, password } = parsed.data;
    const clientIp =
      (req.get('x-forwarded-for') || req.socket.remoteAddress || 'unknown')
        .split(',')[0]
        ?.trim() || 'unknown';
    const rateKey = `${email}|${clientIp}`.slice(0, 220);

    const nowMs = Date.now();
    const cutoff = new Date(nowMs - LOGIN_WINDOW_MS);

    // Opportunistically clean old login attempts for this key
    const recentRows = await db
      .select({ attemptedAt: loginAttempts.attemptedAt })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.key, rateKey), gt(loginAttempts.attemptedAt, cutoff)));

    const decision = evaluateLoginRateLimit(
      recentRows.map((r) => r.attemptedAt.getTime()),
      nowMs,
    );

    if (decision.blocked) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      throw new AppError(
        429,
        'RATE_LIMITED',
        `Terlalu banyak percobaan masuk yang gagal. Coba lagi dalam ${decision.retryAfterSeconds} detik.`,
        { retryAfterSeconds: decision.retryAfterSeconds },
      );
    }

    const rows = await db
      .select({
        id: users.id,
        nama: users.nama,
        email: users.email,
        passwordHash: users.passwordHash,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = rows[0];
    const passwordOk = user ? await verifyPassword(password, user.passwordHash) : false;

    if (!user || !passwordOk) {
      await db.insert(loginAttempts).values({ key: rateKey, attemptedAt: new Date(nowMs) });
      // Also prune expired rows globally only occasionally without blocking
      await db
        .delete(loginAttempts)
        .where(and(eq(loginAttempts.key, rateKey), sql`${loginAttempts.attemptedAt} < ${cutoff}`));

      throw new AppError(401, 'UNAUTHORIZED', 'Email atau kata sandi salah.');
    }

    // Clear failed attempts on successful login
    await db.delete(loginAttempts).where(eq(loginAttempts.key, rateKey));

    const { token } = await createSessionForUser(user.id);
    res.cookie(SESSION_COOKIE_NAME, token, getCookieOptions());
    res.json({
      user: {
        id: user.id,
        nama: user.nama,
        email: user.email,
        avatarUrl: user.avatarUrl,
      },
    });
  } catch (err) {
    sendError(res, err);
  }
});

authRouter.post('/logout', async (req, res) => {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken && typeof rawToken === 'string') {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawToken)));
    }
    const opts = getCookieOptions();
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
      path: opts.path,
      ...(opts.partitioned ? { partitioned: true } : {}),
    });
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});
