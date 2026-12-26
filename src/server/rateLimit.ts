export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 60_000;

export interface RateLimitDecision {
  blocked: boolean;
  retryAfterSeconds: number;
  recentCount: number;
}

export function evaluateLoginRateLimit(
  attemptTimestampsMs: number[],
  nowMs: number,
  maxAttempts = LOGIN_MAX_ATTEMPTS,
  windowMs = LOGIN_WINDOW_MS,
): RateLimitDecision {
  const cutoff = nowMs - windowMs;
  const recent = attemptTimestampsMs
    .filter((t) => t > cutoff && t <= nowMs)
    .sort((a, b) => a - b);

  if (recent.length >= maxAttempts) {
    const oldestInWindow = recent[recent.length - maxAttempts] ?? recent[0];
    const retryAfterMs = Math.max(1000, oldestInWindow + windowMs - nowMs);
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      recentCount: recent.length,
    };
  }

  return {
    blocked: false,
    retryAfterSeconds: 0,
    recentCount: recent.length,
  };
}
