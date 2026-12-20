# MMMMM V2 Security Audit

| | |
|---|---|
| Project | MMMMM (MikeMikeMikeMikeMikesToken) V2 and its mint signer service |
| Auditor | Claude (AI), engaged as the project's auditor |
| Date | 2026-10-29 |
| Audited commit | `c2b3ec3` (V2 2.0.0, the version live on Sepolia at `0xD552C119f30280a283E4658ba35aa50a802bD4C4`) |
| Fix commit | V2 2.1.0, the commit containing this report |
| Method | Manual line-by-line review, threat modelling, static analysis (Slither), unit tests, stateful fuzzing, symbolic proofs (Halmos), mutation testing |

> **Independence.** The auditor also wrote the code under review. Every claim below is backed by a reproducible test, proof, or tool run in this repository, so you can check it rather than trust it. A public bug bounty after mainnet launch is still recommended, because it brings reviewers who share none of the author's assumptions.

---

## 1. Summary

> **Post-audit change (2026-12-19), by owner decision.** The signer service ships with no identity check and no per-IP weekly authorization cap. Its only bot defenses are now the Turnstile captcha and a per-IP *request* limit (10 per 10 minutes). That reopens **H-01** and **M-02** as accepted risks: one operator with a captcha-solving service can again collect ~3,000 authorizations per window from a single IP, enough to claim the whole week's 555 tokens, and build leap loyalty on every wallet. The on-chain contracts are unchanged, so every contract finding and proof below still holds.

The on-chain contracts contain **no critical, high or medium severity defects**. The supply cap is proven, not just tested: symbolic execution shows that no sequence of mints, leap registrations, releases or time passing can mint more than `555.555 + 555 × windowsOpened` tokens, and so never more than `MAX_SUPPLY`. Section 6.3 states exactly which parts are proven symbolically, and which by exhaustive enumeration or fuzzing where SMT solvers fall short. Mutation testing (section 6.4) confirms the test suite catches every behavior-changing bug injected into the contract.

The most serious issue was off-chain. The signer service rate-limited **requests** instead of **authorizations issued**, so a single IP address with a captcha-solving bot could collect ~3,000 authorizations in one 50-hour window: more than the entire 555-token weekly cap. It was fixed with a per-IP weekly authorization cap, which the owner later removed (see the note above). The broader risk behind it, that captcha and IP limits are weak Sybil resistance (M-02), is accepted: identity checks were built and then dropped to keep minting open to everyone.

| Severity | Found | Fixed | Acknowledged |
|---|---|---|---|
| Critical | 0 | – | – |
| High | 1 | 0 | 1 |
| Medium | 2 | 0 | 2 |
| Low | 4 | 4 | 0 |
| Informational | 8 | 3 | 5 |

Neither accepted finding is a contract defect. M-01 (owner and signer trust) is a trust limit, mitigated operationally and tracked in the mainnet checklist (section 7). H-01 and M-02 are off-chain bot risks the owner chose to accept; the contract still caps any farm at 555 tokens a week.

---

## 2. Scope

| File | Lines | Notes |
|---|---|---|
| `contracts/v2/MikeMikeMikeMikeMikesTokenV2.sol` | 388 | Token, weekly mint, leap jubilee, owner controls |
| `contracts/v2/OwnerVesting.sol` | 28 | Owner allocation vesting wallet |
| `signer-service/src/*.ts` | 424 | Off-chain EIP-712 mint authorization service |

**Dependencies relied on, not re-audited:** OpenZeppelin Contracts 5.6.1 (ERC20, ERC20Burnable, Ownable2Step, Pausable, EIP712, ECDSA, SafeERC20, VestingWallet), which are widely audited. The vendored BokkyPooBah date library was reviewed only for the functions V2 calls (`timestampToDate`, `timestampFromDate`), and fuzz tests cross-check its outputs against independent calendar rules.

**Out of scope:** V1 (MMMMMC Classic), the deploy scripts (reviewed informally), and the mint frontend, which does not exist yet and will need its own review.

---

## 3. System overview and trust model

**Supply.** At most 2,107,335.555 MMMMM: 555.555 to the owner (vested) plus 555 per week for 3,796 Wednesday windows. A window runs Tue 10:00 to Thu 12:00 UTC, the 50 hours during which it is Wednesday somewhere on Earth. Each address mints 1 token per window, with an EIP-712 authorization from the mint signer. Unclaimed weekly capacity funds a leap-day jubilee every four years: addresses with 10+ mints since their last registration share it pro-rata, capped at 5 tokens per Wednesday minted, streamed over 52 weeks.

| Role | Can | Cannot |
|---|---|---|
| **Owner** (should be a Safe) | Rotate the mint signer; pause/unpause minting, leap registration and leap releases; recover ERC-20s sent to the token contract | Mint directly; move anyone's tokens; pause transfers or burns; change any supply constant; renounce ownership |
| **Mint signer** (hot key in the signer service) | Authorize one mint per address per week, up to 555 per week in total | Exceed the weekly cap; authorize a past or future week; mint to an address other than the one signed |
| **Vesting beneficiary** | Receive the vested allocation; hand the role on in two steps | Accelerate vesting; renounce (which would strand the funds) |
| **Anyone** | Relay a valid authorization (tokens always go to the authorized account); register for and release leap shares they earned | Anything else |

The contract is **not upgradeable**. There is no proxy, so the code above is the code forever. The owner can't change any rule.

---

## 4. Findings

Severity follows the usual impact × likelihood matrix. **Critical/High**: funds or supply at risk, or the core promise broken. **Medium**: a meaningful but bounded or trust-dependent risk. **Low**: minor harm or a narrow edge case. **Informational**: no direct risk; clarity, robustness or defense in depth.

### H-01: One IP could obtain the entire weekly allocation · Signer service · **Fixed, then removed by owner decision (2026-12-19); accepted risk**

`server.ts` applied a fixed-window limit of 10 requests per 10 minutes per IP. Each request with a solved captcha and a fresh address gets a new authorization, so one IP could collect up to 3,000 authorizations during a 50-hour window, more than the 555 the contract allows per week. A single botter on a single machine could take every token every week. Captcha-solving services make solving the captchas cheap.

**Fix.** `Authorizer` now caps **new authorizations per IP per week** (`MAX_AUTHORIZATIONS_PER_IP_PER_WEEK`, default 3). Repeat requests for an already-authorized account return the cached signature and don't count. The counter is reserved before signing, so parallel requests can't overshoot, and it is released if signing fails. Tests: `caps new authorizations per IP per week…` and `parallel requests from one IP cannot overshoot the weekly cap`.

**Residual.** Attackers with many IPs (residential proxies) are limited only by cost. See M-02.

### M-01: Owner and mint signer are trusted for issuance fairness · Design · **Acknowledged**

Whoever controls the mint signer can authorize up to 555 addresses per week, and the owner can rotate the signer instantly. A compromised or malicious owner could therefore direct the weekly allocation to addresses they control. That stays capped at 555/week; the supply cap still holds. The owner can also pause minting during a week (its unclaimed capacity then flows into the next leap pool), pause through a leap registration window (no pool is snapshotted that leap; the capacity rolls forward), or pause leap releases indefinitely.

These powers are deliberate. Signer rotation must be instant to respond to a leaked signer key, and pausing is the only emergency brake. Mitigations:
- The owner must be a Safe multisig on mainnet. The deploy script refuses an EOA owner on mainnet.
- The signer key lives in a KMS, separate from the owner.
- Monitor `MintSignerUpdated`, `Paused`, and the rate of `WeeklyMint` events.
- Publish these powers to holders, as this report does.

### M-02: Sybil resistance was captcha plus per-IP limits only · Signer service · **Acknowledged (accepted risk, owner decision 2026-12-19)**

"One token per person per week" was enforced only as one per address, and the signer service had only Turnstile and per-IP limits. A farmer with residential proxies and a captcha-solving service could claim a large share of each week's 555 tokens. Each claimed address also built leap loyalty, so a farm compounded into a larger share of every jubilee.

**Attempts, then accepted.** Two defenses were built and dropped before launch. First, Sign-In with Ethereum plus a 30-day wallet-age check: SIWE proves only key control, which costs a farm nothing, and the age check failed open. Then World ID proof of personhood (one wallet per person), dropped by owner decision to keep minting open to everyone. The service now authorizes any wallet that passes the captcha.

**Residual risk (Acknowledged):** a farm with a captcha-solving service can claim most or all of each week's 555 tokens, and every farmed wallet builds leap loyalty. The contract still caps this at 555 tokens a week, and the supply cap holds. If farming appears, a defense can be added back in the signer service without redeploying the contract.

Keep the monitoring items in section 7 (authorization spikes per /24 or ASN; leap registrations funded from one source) as a second line of defense.

### L-01: Registering for an empty leap pool erased loyalty for nothing · Contract · **Fixed**

If every closed week since the previous leap had been fully minted, the leap pool would snapshot at 0. Registrants would still have their loyalty counters reset, losing up to four years of accumulated weight for a zero payout.

**Fix.** `registerForLeap` reverts with `EmptyLeapPool` when the snapshot would be 0, so nobody can register and every weight carries over to the next leap. A new view, `currentLeapPool()`, shows the pool before anyone registers, so frontends can display it. Tests: `test_emptyLeapPoolRevertsAndKeepsLoyalty`, `test_currentLeapPoolIncludesBudgetReturnedByPreviousLeap`, and the fuzz invariant `leapPoolPreviewMatchesSnapshot`.

### L-02: Client IP could be spoofed through X-Forwarded-For · Signer service · **Fixed**

`TRUST_PROXY=true` made Express trust one hop of `X-Forwarded-For`. If the service is exposed directly, or behind more than one proxy, a client can set that header and appear as any IP, bypassing every per-IP limit.

**Fix.** `TRUST_PROXY` now takes the exact number of proxy hops (`true` still means 1). `.env.example` explains when to set it, and it is off by default. Test: `TRUST_PROXY accepts false, true (one hop) or a hop count`.

### L-03: Captcha verification had no timeout or hostname binding · Signer service · **Fixed**

The Turnstile verification `fetch` had no timeout, so a slow Cloudflare could tie up request handlers. Network errors surfaced as HTTP 500s. And the response's `hostname` wasn't checked, so tokens solved on other sites using the same widget key were accepted.

**Fix.** The fetch now has a 5-second timeout, any error counts as a failed captcha, and `TURNSTILE_HOSTNAME`, when set, must match. Tests: `captcha.test.ts`.

### L-04: Error responses could leak stack traces · Signer service · **Fixed**

`/health` didn't catch RPC failures, and malformed JSON bodies reached Express's default error handler. Outside `NODE_ENV=production`, that handler returns HTML stack traces with file paths.

**Fix.** `/health` returns `503 {"error":"rpc_unavailable"}` on RPC failure, and a final JSON error handler never echoes internal details.

### I-01: `MAX_SUPPLY` was not checked at mint time · Contract · **Fixed**

The cap was enforced only through accounting, which is correct (and now proven) but leaves no backstop if a future edit broke the accounting. `_update` now reverts with `MaxSupplyExceeded` whenever a mint would push `totalMinted()` above `MAX_SUPPLY`. That costs about 2,100 gas per mint. Halmos proves the revert is unreachable from any valid state (`check_mintPreservesInvariant`). Test: `test_mintBeyondMaxSupplyReverts`.

### I-02: `weeklyRemaining()` ignored the pause · Contract · **Fixed**

It reported capacity as available while minting was paused. It now returns 0 while paused, matching `canMint`. Test: `test_weeklyRemainingIsZeroWhilePaused`.

### I-03: No way to see the leap pool before registering · Contract · **Fixed**

Added `currentLeapPool()`; see L-01.

### I-04: `MAX_SUPPLY` is a ceiling that will not be reached · Design · **Acknowledged**

Two pieces of capacity are never minted: the unused part of the **final** leap pool (2096), which is never finalized, and the unclaimed slots of the ~179 weeks between that leap and the program's end on 2099-08-04, since no later leap exists to collect them. Real supply will be below 2,107,335.555. Describe `MAX_SUPPLY` publicly as a cap, not a target.

### I-05: The first registrant fixes the leap pool's snapshot time · Contract · **Acknowledged**

The pool is computed when the first registration lands. If a weekly window closes (Thu 12:00 UTC) during the 26-hour leap window, an earlier snapshot excludes that week's unclaimed slots and a later one includes them, a difference of at most 555 tokens. Those slots are not lost; they roll into the next leap. Benign.

### I-06: Signer-service limits are in-memory and per instance · Signer service · **Acknowledged**

Rate-limit and per-IP counters reset on restart and are not shared between instances. Run exactly one instance, or move the counters to Redis before scaling out. A restart mid-window lets each IP claim its weekly quota again.

### I-07: Parallel requests for the same account can count twice against the IP quota · Signer service · **Acknowledged**

Two simultaneous requests for one not-yet-authorized account both reserve a slot. The signatures are identical (ECDSA signing is deterministic), so no extra mint is possible; the cost is only that a legitimate user on a shared IP could hit the quota one request early.

### I-08: Mint transactions can be front-run, harmlessly · Contract · **Acknowledged (by design)**

Anyone who sees a pending `mint(account, deadline, signature)` can submit it first. The token still goes to `account`, and the original transaction reverts with `AlreadyMintedThisWeek`. Relaying is intended, so no fix is needed. The frontend should treat that revert as success when the account's balance went up.

---

## 5. What was verified correct

These were explicitly attacked and hold:

- **Replay:** an authorization binds account, week index, deadline, chain ID and contract address (EIP-712 domain). It can't be reused for another address, week, chain or deployment, or after a fork (OpenZeppelin rebuilds the domain separator when the chain ID changes).
- **Signature malleability:** only 65-byte, low-`s` signatures are accepted. Replay protection is keyed on account+week, not the signature bytes, so malleability couldn't matter anyway.
- **Weekly cap and one-per-address:** enforced in storage before minting; checks-effects-interactions order; no external calls before state updates; no reentrancy surface (no hooks, no ETH).
- **Window maths:** windows open at exactly Tue 10:00 UTC for exactly 50 hours, for exactly 3,796 weeks (proven, see 6.3). The leap window is exactly Feb 28 10:00 to Mar 1 12:00 UTC in Gregorian leap years only (fuzzed against an independent calendar, including the non-leap year 2100).
- **Leap accounting:** pools only reuse capacity from weeks that have already closed; each pool is finalized exactly once; pro-rata rounding always rounds down (proven); per-claimant releases never exceed their share or 5 tokens per Wednesday (proven); no division by zero (a snapshot only persists with a registrant).
- **Integer casts:** `uint128` pool, weight and released values are bounded far below 2^128 by the supply cap; `uint64` timestamps are good to the year 584 billion.
- **Ownership:** two-step transfer on both contracts; renounce disabled on both; the owner can't touch user balances or vesting.
- **Vesting:** 182-day delay, then 730-day linear release of the 555.555 allocation; `release` is permissionless and always pays the current beneficiary.
- **Pause scope:** transfers and burns can never be paused, so holders can always move or exit.
- **Gas/DoS:** no loops or unbounded iteration anywhere in V2.

---

## 6. Verification results

### 6.1 Tests and coverage

`npx hardhat test`: **148 passing** (121 mocha, 27 Solidity), including:
- 9 stateful invariants over random sequences of time jumps, mints, registrations, releases and burns, with canaries proving each path executes;
- fuzz tests of the window calendar, deployment-time alignment and pro-rata rounding (10,000 runs);
- an exhaustive check of the budget arithmetic for every week count. Coverage of `MikeMikeMikeMikeMikesTokenV2.sol` and `OwnerVesting.sol`: **100% lines and statements**. Signer service: **15 passing**.

### 6.2 Static analysis

Slither 0.11.6, all 101 detectors: **0 findings** on both contracts. The `timestamp` detector is excluded, because the contract is a calendar by design. Each inline suppression carries a written justification.

### 6.3 Symbolic proofs (Halmos)

`test/halmos/MikeMikeMikeMikeMikesTokenV2.symbolic.t.sol`, run with `halmos --match-contract SymbolicTest`. Each property is proven for **every** input, not a sample. The supply proof is an induction:

- **Invariant.** Minted-in-closed-weeks + reserved leap pools ≤ 555 × windowsClosed. The current week ≤ 555. Leap releases + the unusable part of the latest pool ≤ reserved leap pools.
- **Base case.** The invariant holds at deployment.
- **Inductive step.** Every state change preserves it: time passing, a mint, a first or later leap snapshot (including finalizing the previous pool), a registration into an existing pool, and a release.
- **Conclusion.** The invariant implies totalMinted ≤ 555.555 + 555 × windowsOpened ≤ MAX_SUPPLY.

All proofs pass (Halmos 0.3.3 with the z3 solver):

| Proof | What it establishes | Paths |
|---|---|---|
| `check_invariantHoldsAtDeploy` | Base case: the invariant holds right after deployment | 1 |
| `check_windowSchedule` | Week k's window opens at a Tuesday 10:00 UTC for exactly 50 hours, for exactly 3,796 weeks; `currentWeek`, `windowsOpened` and `windowsClosed` agree at every instant | 54 |
| `check_timePassingPreservesInvariant` | Time step: for any two instants t1 ≤ t2, the invariant at t1 implies it at t2 | 300 |
| `check_mintPreservesInvariant` | Mint step: any successful mint, at any instant, for any account and any signature, adds exactly 1 token and preserves the invariant. The `MaxSupplyExceeded` backstop can never fire from a valid state | 290–347 |
| `check_firstLeapSnapshotPreservesInvariant` | First-ever leap snapshot, with the weekly window open or closed | 33 |
| `check_laterLeapSnapshotPreservesInvariant` | Later snapshot: finalizes the previous pool (returning exactly its unused part) and snapshots the next | 81 |
| `check_laterRegistrationOnlyAddsWeight` | Registering into an existing pool moves no accounting counter | 4 |
| `check_unusedPoolShrinksAsWeightGrows` | More registered weight can only shrink a pool's unusable part | 15 |
| `check_releaseNeverExceedsShare` | At any time, after any earlier releases, a claimant never exceeds their share or 5 tokens per Wednesday | 29 |
| `check_totalMintedIsCumulativeIssuance` | `totalMinted()` = 555.555 + weekly mints + leap releases | 2 |
| `check_invariantImpliesSupplyBounds` | The invariant implies minted ≤ the elapsed weekly budget | 11 |

**Where the solver needed help, and what covers those spots instead.** SMT solvers cannot reason about some multiplications of unknown values. Each such spot is covered another way, and each is listed here so that nothing is hidden:

1. **Products of the week count and 555 × 10^18.** These are checked for every possible week count (0–3,796) by `test_weeklyBudgetArithmeticForEveryWeekCount`, which is a complete proof by enumeration. The same test confirms `OWNER_ALLOCATION + 555 × 3,796 = MAX_SUPPLY` exactly.
2. **Pro-rata rounding.** floor(E·a/W) + floor(E·b/W) ≤ floor(E·(a+b)/W), because the left side is a whole number no greater than E·a/W + E·b/W = E·(a+b)/W, and floor(E·(a+b)/W) is the largest such whole number. Applied claimant by claimant, all shares together are at most floor(E·W/W) = E. This is fuzzed against the contract by `testFuzz_leapReleasesNeverExceedEffectivePool`: 10,000 runs with three claimants releasing at random times.
3. **Release maths** is proven symbolically for every release time and every prior release amount, in two pool configurations: one where the per-Wednesday ceiling binds and one where it doesn't. Point 2 covers arbitrary pools and weights.
4. **Leap snapshots** are proven at one instant of each part of the leap window (weekly window open, and closed). This is exact rather than sampled: the snapshot reads the clock only through the week counters, and `check_windowSchedule` proves those are constant within each part.
5. **Deployment date.** The proofs use one deployment date. Everything weekly is relative to `PROGRAM_START`, and `testFuzz_programStartsAtTheNextWindowFromAnyDeployTime` shows the constructor always picks the first Tuesday 10:00 UTC at or after any deployment time.
6. **Time horizon.** The proofs cover deployment until one year after the program ends. Every counter is capped after the end, so nothing changes later.

Run them with `halmos --match-contract SymbolicTest --solver z3 --solver-timeout-assertion 60m`, which takes about two hours on a laptop. The default yices solver and the 60-second default limit time out on several proofs.

### 6.4 Mutation testing

`slither-mutate` generated variants of `MikeMikeMikeMikeMikesTokenV2.sol`, each with one deliberate bug: flipped comparisons, changed constants, deleted statements, swapped operators, and so on. It then checked whether the test suite catches each one. A surviving mutant means a bug the tests would miss.

| Mutant kind | Generated (compiling) | Caught by the original suite |
|---|---|---|
| Statement replaced by `revert()` | 59 | 59 (100%) |
| Statement commented out | 65 | 62 |
| Operator, constant or type tweak | 572 | 488 |
| **Total** | **696** | **609 (87.5%)** |

All 87 survivors were reviewed by hand.

**37 were real test gaps, and all are now closed.** Each new test was re-run against the saved mutants to confirm it kills them. They fall into these groups:
- Deleted event emissions (`MintSignerUpdated` at deploy, `LeapRegistered`, `LeapReleased`).
- Inexact `windowsOpened()` / `windowsClosed()` arithmetic, and their cap after the program ends.
- The open-week adjustment in the leap-pool calculation: wrong in both directions, and invisible while pools hit the 28,860 cap.
- A second registrant re-snapshotting the pool.
- A spurious `LeapPoolFinalized` for year 0.
- `>` versus `>=` boundaries: the deadline second, the leap window's opening second, and the mint that lands exactly on `MAX_SUPPLY`.
- Leap credits going to `tx.origin` instead of the caller.
- Finalization subtracting the wrong amount.

That last one was masked by a coincidence: under-counting the reserved budget made the next pool larger by the same amount, so the total came out unchanged.

**The other 50 are equivalent mutants.** No test can catch them, because they don't change behavior:
- `constant` turned into `immutable`, or a constant narrowed to `uint128` (the value is unchanged);
- `== 0` turned into `<= 0` (or `< 0`) on unsigned integers;
- `storage` turned into `memory` inside read-only views;
- timestamps narrowed to `uint32` (safe until 2106; the program ends in 2099), and weights narrowed to `uint64` (they never exceed 3,796 per account);
- `t - closesAt` turned into `t % closesAt` (equal for every timestamp below 2 × `closesAt`, roughly the year 2086 for the first leap's stream);
- redundant early-exit conditions whose outcome the following line recomputes.

**Result: every non-equivalent mutant is now caught.** `OwnerVesting.sol` was not mutated. It adds 4 one-line overrides to OpenZeppelin's audited `VestingWallet`, and each is tested directly.

---

## 7. Mainnet checklist

Contract-level (must all be true before deploying to mainnet):
- [ ] Deploy V2 **2.1.0** (this commit or later), not the 2.0.0 currently on Sepolia
- [ ] Owner = a Safe multisig (≥2-of-3, hardware-wallet signers); vesting beneficiary = a Safe
- [ ] Mint signer = a dedicated key held in a KMS (AWS/GCP), never on a laptop
- [ ] Verify source on Etherscan; publish this report and the owner powers in section 3

Signer service:
- [x] Sybil resistance beyond captcha: removed by owner decision (2026-12-19); H-01 and M-02 accepted
- [ ] Real Turnstile secret and `TURNSTILE_HOSTNAME`; correct `TRUST_PROXY` hop count; exactly one instance
- [ ] Monitoring and alerts: signer rotation, pause, authorization spikes per /24 or ASN
- [ ] Incident runbook: leaked signer key, meaning rotate via the Safe (`setMintSigner`) and redeploy the service

After launch:
- [ ] Public bug bounty (e.g. Immunefi)
- [ ] Review the mint frontend before it goes live (wallet connection, signature request, transaction construction)

---

## Appendix A: Earlier internal passes (fixed in V2 2.0.0)

| ID | Finding | Status |
|---|---|---|
| L-01 (pass 2) | Plain `VestingWallet` could be renounced, stranding the owner allocation, and transferred in one step | Fixed: `OwnerVesting` with two-step transfer, renounce disabled |
| L-02 (pass 2) | `recoverToken` could not recover MMMMM mistakenly sent to the contract | Fixed |
| L-03 (pass 2) | Invariant fuzzing never reached leap releases, so leap invariants passed vacuously | Fixed: targeted handler moves, canaries, three more invariants |
| M-01 (pass 2) | Owner/signer trust | Carried forward as M-01 above |

## Appendix B: Reproducing this report

```bash
npx hardhat test                                   # unit, fuzz and invariant tests
npx hardhat test --coverage                        # coverage
slither contracts/v2/MikeMikeMikeMikeMikesTokenV2.sol   # needs forge on PATH (reads foundry.toml)
halmos --match-contract SymbolicTest --solver z3 --solver-timeout-assertion 60m   # symbolic proofs, ~2 h (needs Foundry + Halmos)
cd signer-service && npm test && npm run typecheck
```
