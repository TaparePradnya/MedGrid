export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function cutoffIso(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parsePagination(query) {
  const rawLimit = Number(query?.limit ?? 50);
  const rawOffset = Number(query?.offset ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.trunc(rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
  return { limit, offset };
}

export function mlHeaders(secret) {
  return {
    'Content-Type': 'application/json',
    ...(secret ? { 'x-ml-secret': secret } : {}),
  };
}

export function createRateLimiter(maxHits, windowMs, message) {
  const hits = new Map();
  return (req, res) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    // Periodically prune expired IP buckets to prevent unbounded memory growth
    if (hits.size > 500) {
      for (const [key, timestamps] of hits.entries()) {
        if (!timestamps.some((t) => now - t < windowMs)) {
          hits.delete(key);
        }
      }
    }
    const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxHits) {
      hits.set(ip, recent);
      res.status(429).json({ error: message });
      return false;
    }
    recent.push(now);
    hits.set(ip, recent);
    return true;
  };
}
