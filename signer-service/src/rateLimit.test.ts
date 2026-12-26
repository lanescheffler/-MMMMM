import { test } from "node:test";
import assert from "node:assert/strict";
import { RateLimiter, rateLimitKey } from "./rateLimit.ts";

test("allows up to the limit per window, then blocks until the window resets", () => {
  const limiter = new RateLimiter(3, 1000);
  assert.equal(limiter.allow("ip", 0), true);
  assert.equal(limiter.allow("ip", 1), true);
  assert.equal(limiter.allow("ip", 2), true);
  assert.equal(limiter.allow("ip", 3), false);
  assert.equal(limiter.allow("other-ip", 3), true);
  assert.equal(limiter.allow("ip", 1000), true);
});

test("memory stays bounded: expired keys go first, then the oldest live ones", () => {
  const limiter = new RateLimiter(1, 1000, 3);
  limiter.allow("a", 0);
  limiter.allow("b", 1);
  limiter.allow("c", 2);
  limiter.allow("d", 3);
  assert.equal(limiter.size, 3);
  assert.equal(limiter.allow("b", 4), false, "b is still tracked and over its limit");
  assert.equal(limiter.allow("a", 5), true, "a was evicted as the oldest entry");

  for (let i = 0; i < 10_000; i++) limiter.allow(`flood-${i}`, 10 + i);
  assert.equal(limiter.size, 3);
  limiter.allow("late", 50_000);
  assert.equal(limiter.size, 1, "everything expired is dropped");
});

test("a key that renews its window moves to the back of the eviction order", () => {
  const limiter = new RateLimiter(1, 10, 2);
  limiter.allow("a", 0);
  limiter.allow("b", 5);
  limiter.allow("a", 10); // a's window expired: renewed, now newest
  limiter.allow("c", 11); // full: evicts b (oldest), keeps a
  assert.equal(limiter.allow("a", 12), false);
  assert.equal(limiter.allow("b", 12), true);
});

test("rate-limit keys: IPv4 as is, IPv6 grouped by /64", () => {
  assert.equal(rateLimitKey("203.0.113.7"), "203.0.113.7");
  assert.equal(rateLimitKey("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(rateLimitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(rateLimitKey("2001:0db8:0001:0002::1"), "2001:db8:1:2::/64");
  assert.equal(rateLimitKey("2001:DB8:1:2::ffff%eth0"), "2001:db8:1:2::/64");
  assert.equal(rateLimitKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(rateLimitKey("::1"), "0:0:0:0::/64");
  assert.equal(rateLimitKey("unknown"), "unknown");
});
