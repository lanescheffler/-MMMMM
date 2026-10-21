import { test } from "node:test";
import assert from "node:assert/strict";
import { RateLimiter } from "./rateLimit.ts";

test("allows up to the limit per window, then blocks until the window resets", () => {
  const limiter = new RateLimiter(3, 1000);
  assert.equal(limiter.allow("ip", 0), true);
  assert.equal(limiter.allow("ip", 1), true);
  assert.equal(limiter.allow("ip", 2), true);
  assert.equal(limiter.allow("ip", 3), false);
  assert.equal(limiter.allow("other-ip", 3), true);
  assert.equal(limiter.allow("ip", 1000), true);
});
