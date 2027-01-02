const buckets = new Map();

const DEFAULT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MAX_FAILURES = 10;

export function getClientIp(request) {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

function pruneExpired(now) {
  if (buckets.size < 500) return;
  for (const [key, entry] of buckets.entries()) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}

export function checkRateLimit(
  key,
  { maxFailures = DEFAULT_MAX_FAILURES, windowMs = DEFAULT_WINDOW_MS } = {}
) {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxFailures) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordRateLimitFailure(
  key,
  { windowMs = DEFAULT_WINDOW_MS } = {}
) {
  const now = Date.now();
  pruneExpired(now);
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  existing.count += 1;
}

export function clearRateLimit(key) {
  buckets.delete(key);
}
