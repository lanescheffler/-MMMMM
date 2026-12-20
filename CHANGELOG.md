# MMMMM Token - Changelog

All notable changes to this project are documented here.  
**Current Version:** V2 2.1.0 (2.0.0 is live on Sepolia); V1 1.6.1 (original source at tag `v1.6.0`)

---

## [Signer service] - 2026-12-19

No contract changes.

- **Open minting (owner decision):** any wallet that passes the Turnstile captcha gets one authorization per week. Removed the SIWE and 30-day wallet-age checks (SIWE proved only key control, which costs a farm nothing, and the age check failed open) and the per-IP weekly authorization cap (`MAX_AUTHORIZATIONS_PER_IP_PER_WEEK`). The per-IP request rate limit stays. This reopens audit findings H-01 and M-02 as accepted risks.
- `/authorize` takes `{account, captchaToken}` again, and the captcha is checked before any chain lookups.
- **Dependencies:** `body-parser` 2.4.0 in the lockfile (fixes a high-severity DoS advisory, GHSA-27r3-jxmh-p828).

---

## [V2 2.1.0] - 2026-10-29

Fixes from the third internal audit pass; full report in [audits/V2_AUDIT.md](./audits/V2_AUDIT.md).

- **L-01:** `registerForLeap` reverts with `EmptyLeapPool` instead of resetting everyone's loyalty for a zero pool. New `currentLeapPool()` view shows the pool before registering.
- **I-01:** `MAX_SUPPLY` is now also a hard check on every mint (`MaxSupplyExceeded`), as defense in depth.
- **I-02:** `weeklyRemaining()` returns 0 while minting is paused.
- **Signer service:** H-01, at most `MAX_AUTHORIZATIONS_PER_IP_PER_WEEK` (default 3) new authorizations per IP per week; previously one IP could obtain the whole weekly cap. L-02, `TRUST_PROXY` takes an exact hop count. L-03, Turnstile verification has a timeout and an optional hostname check. L-04, JSON error responses with no stack traces.
- **Verification:** Halmos symbolic proofs of the supply invariant (`test/halmos/`, their own CI workflow), mutation testing (every behavior-changing mutant now caught; 11 new tests), and Slither on `OwnerVesting`.

---

## [V1 1.6.1] - 2026-10-28

- Renamed V1 to "MikeMikeMikeMikeMikesToken Classic" / MMMMMC so it never shares V2's MMMMM name and symbol. No logic changes; the original 1.6.0 source stays at tag `v1.6.0`.
- `npm run deploy:v1:sepolia` now deploys the optimized production build, matching V2.

---

## [V2 2.0.0] - 2026-10-21

New contract in `contracts/v2/`, alongside the unchanged V1.

- **Supply:** max 2,107,335.555 = 3,796 Wednesdays (52 x 73) x 555/week + 555.555 owner allocation. Minting ends after the final Wednesday. Burns are permanent (cumulative minted is tracked).
- **Weekly mint:** one token per address per window (Tue 10:00 - Thu 12:00 UTC, "Wednesday anywhere on Earth"), requiring an EIP-712 authorization bound to account, week and deadline. Relayable; tokens always go to the authorized account.
- **Leap jubilee:** funded only by unclaimed weekly slots from closed weeks (max 28,860 per leap). Registration Feb 28 10:00 - Mar 1 12:00 UTC for addresses with 10+ Wednesday mints since their last leap; pro-rata by loyalty, max 5 tokens per Wednesday, streamed over 52 weeks; unused pool returns to the budget.
- **Owner allocation** minted at deploy into `OwnerVesting` (two-step beneficiary transfer, renounce disabled). No owner mint function.
- **Owner powers:** rotate signer, immediate mint pause (transfers never paused), recover mistaken token transfers including MMMMM. Renounce disabled.
- **Tooling:** V2 deploy script with pre-flight guards and post-deploy checks; `signer-service/` for issuing authorizations; CI with tests, signer-service checks, and Slither.
- **Audit:** two internal audit passes. All findings fixed except M-01 (owner/signer trust), which is mitigated operationally: Safe owner, separate signer key, monitoring.

---

## [Unreleased] - Repo cleanup - 2026-08-27

No contract behavior changed; this is repository hygiene only.

### 🧹 Removed

- ~35MB of build artifacts that were accidentally tracked in git instead of
  gitignored: `artifacts/` (root), `contracts/artifacts/`,
  `contracts/dateTime/artifacts/`, and `tests/artifacts/` (21MB of orphaned
  output for `.sol` test files already deleted in the v1.4.0 cleanup - the
  `tests/` directory had no source left, only leftover output).
- `ignition/modules/Counter.ts` - referenced a `Counter` contract deleted in
  the v1.4.0 cleanup; broken/unrunnable as it stood.
- `contracts/dateTime/TestDateTime.sol` and
  `contracts/dateTime/BokkyPooBahsDateTimeContract.sol` - example/demo
  contracts bundled with the vendored date library, not imported by the
  token contract, any script, or any test.
- `.deps/` (3.0MB) - vendored dependency source from an abandoned experiment
  with Hardhat 3's `npm:`/`github:` import resolution; verified the project
  compiles all Solidity files without it (dependencies actually resolve
  through `node_modules`).
- `.states/` (4.8MB) - stale local EDR network-state snapshots dated
  Nov 2025, untouched by any compile/test run and not read by any config.

### 🔧 Fixed

- `.gitignore` only excluded `/artifacts` and `/cache` at the repo root, so
  nested build-output directories under `contracts/` and `tests/` slipped
  through. Broadened to `artifacts/` and `cache/` (match anywhere), and
  added `.deps` and `.states`.
- README's "Project Structure" section referenced several already-deleted
  files (`deploy_with_ethers.ts`, `deploy_with_web3.ts`,
  `tests/token_test.sol`, a `docs/` folder that doesn't exist) and omitted
  files that do exist (`scripts/test-sepolia.ts`, `contracts/mocks/`, most
  of the root-level documentation). Rewritten to match the actual tree.

---

## [1.6.0] - 2026-08-26

### 🔄 Changed (Access control)

- **Removed the `tx.origin == msg.sender` (`OnlyEOA`) gate on `humpdayMint()`.**
  It permanently blocked smart-contract wallets (Safe, ERC-4337 accounts)
  from ever minting, while not meaningfully preventing Sybil minting - an
  attacker could already mint from any number of distinct EOAs regardless of
  this check. Any address, EOA or contract, can now call `humpdayMint()`.
- Added `contracts/mocks/MintCaller.sol`, a minimal test helper, and a test
  proving a contract caller mints successfully.

---

## [1.5.0] - 2026-08-26

### 🐛 Fixed (Critical mint-logic bugs)

- **Weekly regular mint never reset per user.** `userMinted` was set once on a
  user's first regular Wednesday mint and never cleared, so `humpdayMint()`
  reverted with `AlreadyMinted` for that address on every subsequent
  Wednesday. Fixed by gating regular mints on a new `userMintWeek` mapping
  keyed to the current hump-week, which naturally advances every week.
- **Global weekly cap (`humpdayState.minted`) reset up to 3x per hump-week.**
  `resetHumpdayLimit()` reset whenever the UTC calendar day changed, but the
  hump-day window spans three UTC days (Tue afternoon → Wed → Thu morning),
  so the 555.555-token cap could reset once per day within that window
  instead of once per week. Fixed by keying resets off a stable per-week
  anchor (`currentHumpWeekAnchor()`) instead of the raw day offset.
- **`isGlobalLeapDay()` always returned `false`.** It called
  `BokkyPooBahsDateTimeLibrary.isLeapYear(uint16(year))`, but that library
  function expects a Unix *timestamp*, not a bare year - passing e.g. `2028`
  resolved to 1970-01-01, which is never a leap year. This made the leap-day
  mint event completely unreachable. Fixed by calling
  `isLeapYear(block.timestamp)`.
- **Leap-day minting was additionally gated behind `isGlobalHumpday()`,**
  meaning even with the above fixed, leap-day minting only worked in leap
  years where Feb 29 happened to fall in the Tue/Wed/Thu window (roughly half
  of all leap years). `humpdayMint()` now accepts the leap-day path
  independently of humpday status.
- Added `userMintWeek` bookkeeping so a user can't claim both the leap-day
  reward and the regular Wednesday reward in a week where the two overlap.
- `recoverToken()` now uses OpenZeppelin `SafeERC20.safeTransfer` instead of
  a raw `IERC20.transfer` + bool check, for compatibility with non-standard
  ERC20 tokens.

### 🧪 Tests

- Rewrote the humpday/leap-day test sections to use deterministic
  `evm_setNextBlockTimestamp` time travel instead of branching on the real
  wall-clock date at test-run time (the old pattern silently skipped most
  assertions on any day the suite wasn't run on a Wednesday, and never
  exercised a multi-week or cross-day-boundary mint - exactly the paths where
  the bugs above lived).
- Added explicit regression tests: same-user mint on a later Wednesday,
  weekly-cap accumulation across Tue/Wed/Thu, leap-day mint on non-Wednesday
  and zero-overlap leap years, and no-double-dip between leap and regular
  mints in an overlapping week.

---

## [1.4.0] - 2026-06-10

### ✅ Added (Phase 4a: Burn & Recovery)
- **Burn Function** - Public `burn(uint256 amount)` allows users to destroy their own tokens
  - Reduces total supply permanently (deflationary mechanic)
  - No restrictions on amount
  - Emits `TokensBurned` event for transparency
  
- **Emergency Token Recovery** - Owner-only `recoverToken(token, to, amount)` function
  - Recovers ERC20 tokens accidentally sent to contract
  - Safety checks: prevents recovery of MMMMM tokens (protects user funds)
  - Validates recipient and amount
  - Emits `TokenRecovered` event for audit trail

- **Comprehensive Frontend Integration Guide** (`FRONTEND_INTEGRATION.md`)
  - 5-minute quick start for dApp developers
  - 3 complete React component examples
  - 4 advanced patterns (retry, gas optimization, batch operations, real-time updates)
  - Event listening and error handling guides
  - Troubleshooting section

### 🔧 Improved
- Updated version constant to "1.4.0"
- Added 13 new tests for burn and recovery functions
- Removed dead code (legacy pause/unpause stubs)
- Cleaned up template files and old deployment scripts
- Updated package.json with proper npm scripts

### 🧹 Cleanup
- Removed template contracts: `1_Storage.sol`, `2_Owner.sol`, `3_Ballot.sol`, `Counter.sol`, `Counter.t.sol`
- Removed obsolete test files: `Counter.ts`, `Ballot_test.sol`, `storage.test.js`, `token_test.sol`
- Removed legacy deployment scripts: `deploy_with_ethers.ts`, `deploy_with_web3.ts`, `ethers-lib.ts`, `web3-lib.ts`, `send-op-tx.ts`
- Removed duplicate documentation files

### ✅ Test Coverage
- **Total Tests:** 90 passing (100% success rate)
- **Burn Function Tests:** 7 tests (burn mechanics, balance reduction, event emission)
- **Recovery Tests:** 5 tests (access control, validation, safety checks)
- **Version Test:** 1 test (confirms 1.4.0)
- **Pre-Phase 4 Tests:** 77 tests (all still passing - no regressions)

### 📋 Documentation
- Added NatSpec documentation for `burn()` and `recoverToken()` functions
- Added event parameter documentation

---

## [1.3.1] - 2026-06-09

### ✅ Added (Phase 3b: Leap Day Enhancement)
- Added `userLeapYearMinted` mapping to track leap year per user
- Enhanced `humpdayMint()` to reset leap day limits annually
- Users can now mint on every leap year (2024, 2028, 2032, etc.) instead of just once per lifetime

### 🔧 Improved
- Leap day minting now resets per leap year (4-year cycle)
- Better user experience for multi-year participation

### ✅ Test Coverage
- All existing 77 tests passing
- Leap day reset logic validated

---

## [1.3.0] - 2026-06-07

### ✅ Added (Phase 1: Production-Ready Core)
- **Ownable2Step inheritance** - Prevents accidental ownership loss via 2-step transfer
- **ReentrancyGuard** on minting functions - Protects against reentrancy attacks
- **48-Hour Pause Timelock** mechanism
  - `requestPause()` - Schedules pause with 48-hour delay
  - `executePause()` - Executes pause after timelock expires
  - `requestUnpause()` - Schedules unpause with 48-hour delay
  - `executeUnpause()` - Executes unpause after timelock expires
  - Prevents instant contract freezing; gives users time to withdraw

- **Named Constants** (7 total)
  - `HUMP_DAY_LIMIT` = 555.555 tokens
  - `LEAP_MINT_LIMIT` = 5 tokens
  - `REGULAR_MINT_LIMIT` = 1 token
  - `PAUSE_DELAY` = 48 hours
  - Timezone buffer constants for global humpday detection

- **Mainnet Configuration** - Production-ready network settings
- **Sepolia Deployment Script** - Automated testnet deployment with verification

### 🔧 Improved
- Full NatSpec documentation on all functions
- Comprehensive comments explaining game mechanics
- EOA-only checks to prevent contract participation
- Atomic state updates to prevent partial failures
- Idempotent reset logic to prevent duplicate events

### 📋 Documentation
- `README.md` - Rewritten for token features
- `ARCHITECTURE.md` - Technical deep dive (450+ lines)
- `TOKEN_MECHANICS.md` - User/integrator guide (500+ lines)
- `DEPLOYMENT.md` - 9-step Sepolia deployment guide

### ✅ Test Coverage
- 42 → 75 tests (79% increase)
- 13 test suites covering all functionality
- 100% pass rate

---

## [1.0.0] - Initial Release

### ✅ Core Features
- ERC-20 token: `MikeMikeMikeMikeMikesToken` (MMMMM)
- Time-gated minting mechanics
  - Wednesday (Humpday) minting: 1 token max per user, 555.555 weekly cap
  - Leap day special event: 5 tokens max per user, no global cap
- 18-decimal precision (standard for ERC-20)
- Basic access control and state management

---

## Version Scheme

This project uses **Semantic Versioning** (MAJOR.MINOR.PATCH):
- **MAJOR (1)** - Production-ready implementation
- **MINOR (0-4)** - Feature additions (Phase 1-4)
- **PATCH** - Bug fixes and minor improvements

**Current Status:** Production-Ready for Mainnet Deployment

---

## Commit History

- `b119a87` - Phase 4a: Burn function & Emergency token recovery (v1.4.0)
- `ea9d2c0` - Phase 4c: Frontend Integration Guide (v1.4.0)
- `e2f48c5` - Leap Day Enhancement (v1.3.1)
- `5b0baf0` - Phase 1: Production-Ready Core Improvements (v1.3.0)
- `68adccd` - Phase 2b: Comprehensive Documentation
- `5e0c03b` - Phase 2a: Test Coverage Expansion (42→75 tests)
- `a84c3f7` - Phase 3: Security Audit Planning
- `03f5b02` - Manual Security Audit (APPROVED FOR MAINNET)

---

## Next Steps

- ✅ Phase 4a: Burn & Recovery (COMPLETE)
- ✅ Phase 4c: Frontend Integration (COMPLETE)
- ⏳ Phase 4b: Sepolia Testnet Deployment (NEXT)
- ⏳ Phase 4d: Mainnet Deployment (AFTER SEPOLIA VALIDATION)

---

## Security Status

**Latest Audit:** Professional Security Review (v1.0)
- **Score:** 9.2/10
- **Critical Vulnerabilities:** 0
- **Status:** ✅ APPROVED FOR MAINNET

See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for full details.

---

## License

MIT - See LICENSE file for details
