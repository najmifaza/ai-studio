import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRouter } from './src/server/routes/auth.ts';
import { projectsRouter } from './src/server/routes/projects.ts';
import { tasksRouter } from './src/server/routes/tasks.ts';
import { csrfProtection } from './src/server/middleware.ts';
import { AppError, sendError } from './src/server/errors.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (avoid X-Frame-Options to remain compatible with AI Studio preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(csrfProtection);

  // API routes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api', tasksRouter);

  // Catch-all 404 for unknown API routes using uniform error format
  app.use('/api/*', (_req, res) => {
    sendError(res, new AppError(404, 'NOT_FOUND', 'Endpoint API tidak ditemukan.'));
  });

  // Frontend serving: Vite middleware in dev, built dist/ in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Error handler for malformed JSON, etc.
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (
        typeof err === 'object' &&
        err !== null &&
        'type' in err &&
        (err as { type?: string }).type === 'entity.parse.failed'
      ) {
        sendError(res, new AppError(400, 'BAD_REQUEST', 'Format JSON tidak valid.'));
        return;
      }
      sendError(res, err);
    },
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TugasTim berjalan di http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
