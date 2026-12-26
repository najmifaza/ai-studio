import { describe, it, expect } from 'vitest';
import {
  canViewProject,
  canEditTasks,
  canCommentAndAttach,
  canManageColumns,
  canManageMembers,
  canManageProject,
  canRemoveOrDemoteOwner,
  checkTaskVersionConflict,
} from '../permissions.ts';
import {
  hashPassword,
  verifyPassword,
  detectMagicFileType,
  safeResolveUploadPath,
  isAllowedOrigin,
} from '../security.ts';
import { evaluateLoginRateLimit } from '../rateLimit.ts';

describe('RBAC permissions per project', () => {
  it('allows view for OWNER, MEMBER, and VIEWER only', () => {
    expect(canViewProject('OWNER')).toBe(true);
    expect(canViewProject('MEMBER')).toBe(true);
    expect(canViewProject('VIEWER')).toBe(true);
    expect(canViewProject(null)).toBe(false);
    expect(canViewProject(undefined)).toBe(false);
  });

  it('forbids VIEWER from editing tasks, commenting, attaching, or managing columns', () => {
    expect(canEditTasks('VIEWER')).toBe(false);
    expect(canCommentAndAttach('VIEWER')).toBe(false);
    expect(canManageColumns('VIEWER')).toBe(false);
    expect(canEditTasks('MEMBER')).toBe(true);
    expect(canCommentAndAttach('MEMBER')).toBe(true);
    expect(canManageColumns('OWNER')).toBe(true);
  });

  it('restricts project and member management strictly to OWNER', () => {
    expect(canManageMembers('OWNER')).toBe(true);
    expect(canManageMembers('MEMBER')).toBe(false);
    expect(canManageMembers('VIEWER')).toBe(false);

    expect(canManageProject('OWNER')).toBe(true);
    expect(canManageProject('MEMBER')).toBe(false);
    expect(canManageProject('VIEWER')).toBe(false);
  });

  it('blocks removing or demoting the last OWNER', () => {
    expect(
      canRemoveOrDemoteOwner({
        targetCurrentRole: 'OWNER',
        targetNextRole: null,
        totalOwnersInProject: 1,
      }),
    ).toBe(false);

    expect(
      canRemoveOrDemoteOwner({
        targetCurrentRole: 'OWNER',
        targetNextRole: 'MEMBER',
        totalOwnersInProject: 1,
      }),
    ).toBe(false);

    expect(
      canRemoveOrDemoteOwner({
        targetCurrentRole: 'OWNER',
        targetNextRole: 'MEMBER',
        totalOwnersInProject: 2,
      }),
    ).toBe(true);

    expect(
      canRemoveOrDemoteOwner({
        targetCurrentRole: 'MEMBER',
        targetNextRole: null,
        totalOwnersInProject: 1,
      }),
    ).toBe(true);
  });
});

describe('Optimistic concurrency / version conflicts', () => {
  it('flags stale version updates as conflict (409)', () => {
    expect(checkTaskVersionConflict(3, 2)).toBe(true);
    expect(checkTaskVersionConflict(1, 2)).toBe(true);
    expect(checkTaskVersionConflict(2, 2)).toBe(false);
  });
});

describe('Login rate limiting (5 failed attempts / 60s)', () => {
  it('allows up to 4 failures and blocks on the 5th within 1 minute', () => {
    const now = 1_000_000;
    const four = [now - 50_000, now - 40_000, now - 30_000, now - 10_000];
    expect(evaluateLoginRateLimit(four, now).blocked).toBe(false);

    const five = [...four, now - 1_000];
    const blocked = evaluateLoginRateLimit(five, now);
    expect(blocked.blocked).toBe(true);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it('ignores attempts older than 60 seconds', () => {
    const now = 1_000_000;
    const old = [now - 90_000, now - 80_000, now - 70_000, now - 65_000, now - 61_000];
    expect(evaluateLoginRateLimit(old, now).blocked).toBe(false);
  });
});

describe('Password hashing & magic-byte upload validation', () => {
  it('hashes with scrypt and verifies correctly', async () => {
    const hash = await hashPassword('RahasiaTim2026!');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('RahasiaTim2026!', hash)).toBe(true);
    expect(await verifyPassword('SalahSandi', hash)).toBe(false);
  });

  it('detects authentic JPG, PNG, PDF and rejects spoofed files', () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj', 'utf8');
    const fakePdf = Buffer.from('<script>alert(1)</script>', 'utf8');

    expect(detectMagicFileType(jpg)?.mime).toBe('image/jpeg');
    expect(detectMagicFileType(png)?.mime).toBe('image/png');
    expect(detectMagicFileType(pdf)?.mime).toBe('application/pdf');
    expect(detectMagicFileType(fakePdf)).toBeNull();
  });

  it('prevents path traversal when resolving uploaded attachment paths', () => {
    const base = '/tmp/tugastim-uploads';
    expect(safeResolveUploadPath(base, 'abc-123.pdf')).toBe(`${base}/abc-123.pdf`);
    expect(() => safeResolveUploadPath(base, '../secret.env')).toThrow();
    expect(() => safeResolveUploadPath(base, 'sub/file.png')).toThrow();
  });

  it('checks CSRF Origin headers strictly', () => {
    expect(
      isAllowedOrigin(
        'https://tugastim.example.com',
        'tugastim.example.com',
        'localhost:3000',
        undefined,
        'XMLHttpRequest',
      ),
    ).toBe(true);
    expect(
      isAllowedOrigin(
        'https://evil.attacker.test',
        'tugastim.example.com',
        'localhost:3000',
        undefined,
        'XMLHttpRequest',
      ),
    ).toBe(false);
  });
});
