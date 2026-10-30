import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "./config.ts";

const base = {
  CONTRACT_ADDRESS: "0xD552C119f30280a283E4658ba35aa50a802bD4C4",
  SIGNER_PRIVATE_KEY: `0x${"11".repeat(32)}`,
  RPC_URL: "http://localhost:8545",
  TURNSTILE_SECRET: "secret",
};

test("defaults: no proxy trust, 3 authorizations per IP per week", () => {
  const config = loadConfig(base);
  assert.equal(config.trustProxyHops, 0);
  assert.equal(config.maxAuthorizationsPerIpPerWeek, 3);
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
