import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { turnstileVerifier } from "./captcha.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function respondWith(body: unknown, ok = true) {
  globalThis.fetch = (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
}

test("accepts a successful verification for the configured hostname", async () => {
  respondWith({ success: true, hostname: "mmmmm.example" });
  assert.equal(await turnstileVerifier("secret", "mmmmm.example")("token", "ip"), true);
});

test("rejects a token solved on a different hostname", async () => {
  respondWith({ success: true, hostname: "evil.example" });
  assert.equal(await turnstileVerifier("secret", "mmmmm.example")("token", "ip"), false);
});

test("rejects missing tokens, failed verifications and network errors", async () => {
  respondWith({ success: false });
  const verify = turnstileVerifier("secret");
  assert.equal(await verify(undefined, "ip"), false);
  assert.equal(await verify("token", "ip"), false);

  respondWith({ success: true }, false);
  assert.equal(await verify("token", "ip"), false);

  globalThis.fetch = (async () => {
    throw new Error("network down");
  }) as unknown as typeof fetch;
  assert.equal(await verify("token", "ip"), false);
});
