import { test } from "node:test";
import { strict as assert } from "node:assert";
import { Wallet } from "ethers";
import { buildSiweMessage, verifySiwe } from "./siwe.ts";

test("buildSiweMessage creates a valid message", () => {
  const account = "0x1234567890123456789012345678901234567890";
  const message = buildSiweMessage(account);
  assert(message.includes(account));
  assert(message.includes("mmmmm.mint"));
  assert(message.includes("Version: 1"));
  assert(message.includes("Chain ID: 11155111"));
});

test("verifySiwe accepts a valid signature", () => {
  const wallet = new Wallet("0x" + "1".repeat(64));
  const message = buildSiweMessage(wallet.address);
  const signature = wallet.signMessageSync(message);
  const recovered = verifySiwe(message, signature, wallet.address);
  assert.equal(recovered.toLowerCase(), wallet.address.toLowerCase());
});

test("verifySiwe rejects a mismatched signature", () => {
  const wallet1 = new Wallet("0x" + "1".repeat(64));
  const wallet2 = new Wallet("0x" + "2".repeat(64));
  const message = buildSiweMessage(wallet1.address);
  const signature = wallet1.signMessageSync(message);
  assert.throws(
    () => verifySiwe(message, signature, wallet2.address),
    /signature does not match account/
  );
});

test("verifySiwe rejects empty message", () => {
  const wallet = new Wallet("0x" + "1".repeat(64));
  assert.throws(
    () => verifySiwe("", "0x1234", wallet.address),
    /message must be a non-empty string/
  );
});

test("verifySiwe rejects invalid signature format", () => {
  const wallet = new Wallet("0x" + "1".repeat(64));
  const message = buildSiweMessage(wallet.address);
  assert.throws(
    () => verifySiwe(message, "not-a-signature", wallet.address),
    /signature must be a 0x-prefixed hex string/
  );
});

test("verifySiwe rejects invalid account", () => {
  const wallet = new Wallet("0x" + "1".repeat(64));
  const message = buildSiweMessage(wallet.address);
  const signature = wallet.signMessageSync(message);
  assert.throws(
    () => verifySiwe(message, signature, "not-an-address"),
    /claimedAccount must be a valid address/
  );
});
