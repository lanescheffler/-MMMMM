import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, mainnetProblems } from "./config.ts";

const base = {
  CONTRACT_ADDRESS: "0xD552C119f30280a283E4658ba35aa50a802bD4C4",
  SIGNER_PRIVATE_KEY: `0x${"11".repeat(32)}`,
  RPC_URL: "http://localhost:8545",
  TURNSTILE_SECRET: "secret",
};

test("defaults: no proxy trust, Turnstile captcha", () => {
  const config = loadConfig(base);
  assert.equal(config.trustProxyHops, 0);
  assert.equal(config.captchaMode, "turnstile");
});

test("TRUST_PROXY accepts false, true (one hop) or a hop count", () => {
  assert.equal(loadConfig({ ...base, TRUST_PROXY: "false" }).trustProxyHops, 0);
  assert.equal(loadConfig({ ...base, TRUST_PROXY: "true" }).trustProxyHops, 1);
  assert.equal(loadConfig({ ...base, TRUST_PROXY: "2" }).trustProxyHops, 2);
  assert.throws(() => loadConfig({ ...base, TRUST_PROXY: "yes" }));
});

test("requires a Turnstile secret unless captcha is disabled", () => {
  assert.throws(() => loadConfig({ ...base, TURNSTILE_SECRET: "" }));
  assert.equal(loadConfig({ ...base, TURNSTILE_SECRET: "", CAPTCHA_MODE: "disabled" }).captchaMode, "disabled");
});

test("mainnet refuses settings that fail open; other chains are unaffected", () => {
  const weak = loadConfig({ ...base, TURNSTILE_SECRET: "1x0000000000000000000000000000000AA" });
  assert.deepEqual(mainnetProblems(weak, 11155111n), []);
  const problems = mainnetProblems(weak, 1n);
  assert.equal(problems.length, 4);
  assert.match(problems.join("\n"), /TRUST_PROXY/);
  assert.match(problems.join("\n"), /TURNSTILE_HOSTNAME/);
  assert.match(problems.join("\n"), /test secret/);
  assert.match(problems.join("\n"), /ALLOWED_ORIGIN/);

  const good = loadConfig({
    ...base,
    TRUST_PROXY: "1",
    TURNSTILE_HOSTNAME: "example.com",
    ALLOWED_ORIGIN: "https://example.com",
  });
  assert.deepEqual(mainnetProblems(good, 1n), []);
  for (const origin of ["*", "https://*", "http://example.com", "https://example.com/", "https://a.com https://b.com"]) {
    assert.equal(mainnetProblems({ ...good, allowedOrigin: origin }, 1n).length, 1, origin);
  }
});
