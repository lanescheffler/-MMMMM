import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, verifyTypedData } from "ethers";
import { Authorizer, AuthorizationError, MINT_TYPES } from "./authorize.ts";
import type { ContractInfo, MintChain } from "./chain.ts";
import { buildSiweMessage } from "./siwe.ts";

const wallet = Wallet.createRandom();
const accountWallet = Wallet.createRandom();
const account = accountWallet.address;
const info: ContractInfo = {
  name: "MikeMikeMikeMikeMikesToken",
  version: "2",
  chainId: 31337n,
  verifyingContract: Wallet.createRandom().address,
  programStart: 1_000_000n,
  mintSigner: wallet.address,
};

function makeAuthorizer(state: { open?: boolean; week?: bigint; eligible?: boolean; captcha?: boolean } = {}) {
  const chainState = { open: true, week: 3n, eligible: true, captcha: true, ...state };
  const chain: MintChain = {
    currentWeek: async () => ({ open: chainState.open, week: chainState.week }),
    canMint: async () => chainState.eligible,
  };
  const authorizer = new Authorizer({
    chain,
    info,
    wallet,
    verifyCaptcha: async () => chainState.captcha,
    maxPerIpPerWeek: 2,
    minWalletAgeDays: 30,
    etherscanApiKey: "",
  });
  return { authorizer, chainState };
}

function makeSignedMessage(account: string, accountWallet: { signMessageSync(message: string): string }): { message: string; signature: string } {
  const message = buildSiweMessage(account);
  const signature = accountWallet.signMessageSync(message);
  return { message, signature };
}

async function rejectsWith(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (e: unknown) => e instanceof AuthorizationError && e.status === status && e.code === code);
}

test("signs an authorization the contract's signer check would accept", async () => {
  const { authorizer } = makeAuthorizer();
  const { message, signature } = makeSignedMessage(account, accountWallet);
  const auth = await authorizer.authorize(account, "token", message, signature, "1.2.3.4");

  const deadline = info.programStart + 3n * 7n * 86400n + 50n * 3600n;
  assert.equal(auth.week, "3");
  assert.equal(auth.deadline, deadline.toString());
  const domain = { name: info.name, version: info.version, chainId: info.chainId, verifyingContract: info.verifyingContract };
  const recovered = verifyTypedData(domain, MINT_TYPES, { account, week: 3n, deadline }, auth.signature);
  assert.equal(recovered, wallet.address);
});

test("rejects an invalid account", async () => {
  const { authorizer } = makeAuthorizer();
  const { message, signature } = makeSignedMessage(account, accountWallet);
  await rejectsWith(authorizer.authorize("not-an-address", "token", message, signature, "ip"), 400, "invalid_account");
  await rejectsWith(authorizer.authorize(undefined, "token", message, signature, "ip"), 400, "invalid_account");
});

test("rejects an invalid or mismatched signature", async () => {
  const { authorizer } = makeAuthorizer();
  const { message } = makeSignedMessage(account, accountWallet);
  const wrongWallet = Wallet.createRandom();
  const wrongSig = wrongWallet.signMessageSync(message);
  await rejectsWith(authorizer.authorize(account, "token", message, wrongSig, "ip"), 401, "signature_invalid");
});

test("rejects a failed captcha", async () => {
  const { authorizer } = makeAuthorizer({ captcha: false });
  const { message, signature } = makeSignedMessage(account, accountWallet);
  await rejectsWith(authorizer.authorize(account, "bad", message, signature, "ip"), 403, "captcha_failed");
});

test("rejects when the weekly window is closed", async () => {
  const { authorizer } = makeAuthorizer({ open: false });
  const { message, signature } = makeSignedMessage(account, accountWallet);
  await rejectsWith(authorizer.authorize(account, "token", message, signature, "ip"), 409, "window_closed");
});

test("rejects accounts the contract says cannot mint", async () => {
  const { authorizer } = makeAuthorizer({ eligible: false });
  const { message, signature } = makeSignedMessage(account, accountWallet);
  await rejectsWith(authorizer.authorize(account, "token", message, signature, "ip"), 409, "not_eligible");
});

test("returns the same authorization for repeat requests in a week, a new one next week", async () => {
  const { authorizer, chainState } = makeAuthorizer();
  const { message, signature } = makeSignedMessage(account, accountWallet);
  const first = await authorizer.authorize(account, "token", message, signature, "ip");
  const again = await authorizer.authorize(account.toLowerCase(), "token", message, signature, "ip");
  assert.deepEqual(again, first);

  chainState.week = 4n;
  const nextWeek = await authorizer.authorize(account, "token", message, signature, "ip");
  assert.equal(nextWeek.week, "4");
  assert.notEqual(nextWeek.signature, first.signature);
});

test("caps new authorizations per IP per week; repeats don't count; resets next week", async () => {
  const { authorizer, chainState } = makeAuthorizer();
  const [aWallet, bWallet, cWallet] = [0, 1, 2].map(() => Wallet.createRandom());
  const [a, b, c] = [aWallet, bWallet, cWallet].map((w) => w.address);
  const msgA = makeSignedMessage(a, aWallet);
  const msgB = makeSignedMessage(b, bWallet);
  const msgC = makeSignedMessage(c, cWallet);
  await authorizer.authorize(a, "token", msgA.message, msgA.signature, "1.1.1.1");
  await authorizer.authorize(a, "token", msgA.message, msgA.signature, "1.1.1.1");
  await authorizer.authorize(b, "token", msgB.message, msgB.signature, "1.1.1.1");
  await rejectsWith(authorizer.authorize(c, "token", msgC.message, msgC.signature, "1.1.1.1"), 429, "ip_weekly_limit");
  await authorizer.authorize(c, "token", msgC.message, msgC.signature, "2.2.2.2");

  chainState.week = 4n;
  await authorizer.authorize(c, "token", msgC.message, msgC.signature, "1.1.1.1");
});

test("parallel requests from one IP cannot overshoot the weekly cap", async () => {
  const { authorizer } = makeAuthorizer();
  const accountWallets = Array.from({ length: 10 }, () => Wallet.createRandom());
  const results = await Promise.allSettled(
    accountWallets.map(async (acctWallet) => {
      const acct = acctWallet.address;
      const { message, signature } = makeSignedMessage(acct, acctWallet);
      return authorizer.authorize(acct, "token", message, signature, "3.3.3.3");
    })
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
});
