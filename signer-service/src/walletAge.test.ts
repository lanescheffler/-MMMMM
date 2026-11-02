import { test } from "node:test";
import { strict as assert } from "node:assert";
import { checkWalletAge } from "./walletAge.ts";

test("checkWalletAge accepts local chain (chainId 31337)", async () => {
  const result = await checkWalletAge(
    "0x0000000000000000000000000000000000000001",
    30,
    31337n,
    ""
  );
  assert.equal(result, true);
});

test("checkWalletAge accepts any account without API key", async () => {
  const result = await checkWalletAge(
    "0x0000000000000000000000000000000000000001",
    30,
    11155111n,
    ""
  );
  assert.equal(result, true);
});

test("checkWalletAge rejects invalid address", async () => {
  await assert.rejects(
    () => checkWalletAge("not-an-address", 30, 11155111n, ""),
    /account must be a valid address/
  );
});

test("checkWalletAge accepts checksum and lowercase addresses", async () => {
  // No API key, so both should just return true
  const checksumAddr = "0x0000000000000000000000000000000000000001";
  const lowercaseAddr = checksumAddr.toLowerCase();

  const r1 = await checkWalletAge(checksumAddr, 30, 11155111n, "");
  const r2 = await checkWalletAge(lowercaseAddr, 30, 11155111n, "");

  assert.equal(r1, true);
  assert.equal(r2, true);
});
