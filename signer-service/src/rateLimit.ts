const DEFAULT_MAX_KEYS = 10_000;

/**
 * Fixed-window, in-memory request limiter keyed by e.g. client IP. Memory is bounded:
 * every key gets the same window, so the map (kept in insertion order) is also sorted
 * by expiry, and eviction only ever removes entries from the front.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(limit: number, windowMs: number, maxKeys: number = DEFAULT_MAX_KEYS) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  allow(key: string, now: number = Date.now()): boolean {
    const entry = this.hits.get(key);
    if (entry && now < entry.resetAt) {
      entry.count += 1;
      return entry.count <= this.limit;
    }
    // Re-insert so the key moves to the back, keeping the map sorted by expiry.
    if (entry) this.hits.delete(key);
    this.evict(now);
    this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
    return true;
  }

  get size(): number {
    return this.hits.size;
  }

  /** Drops expired entries, then the oldest live ones if still full. Amortized O(1). */
  private evict(now: number): void {
    for (const [key, entry] of this.hits) {
      if (now < entry.resetAt && this.hits.size < this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}

/**
 * Rate-limit key for a client IP. IPv6 clients are grouped by /64, the block a single
 * host or ISP customer is usually given, so rotating addresses inside it does not
 * reset the limit. IPv4 (including IPv4-mapped IPv6) is keyed by the full address.
 */
export function rateLimitKey(ip: string): string {
  const address = ip.split("%")[0].toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(":")) return address;

  const [head, tail = ""] = address.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = address.includes("::") && tail ? tail.split(":") : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  const groups = address.includes("::") ? [...headGroups, ...Array(Math.max(missing, 0)).fill("0"), ...tailGroups] : headGroups;
  if (groups.length !== 8) return address;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
