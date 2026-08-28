# MMMMM Token Mechanics - Examples & Scenarios

**Version:** 1.3.0  
**Last Updated:** 2026-06-07

---

## Table of Contents

1. [Quick Start Examples](#quick-start-examples)
2. [Scenario Walkthrough](#scenario-walkthrough)
3. [Regular Wednesday Minting](#regular-wednesday-minting)
4. [Leap Day Mechanics](#leap-day-mechanics)
5. [Pause/Unpause Workflows](#pauseunpause-workflows)
6. [Common Mistakes](#common-mistakes)
7. [Troubleshooting](#troubleshooting)

---

## Quick Start Examples

### Example 1: Check if Today is Humpday

```javascript
const { ethers } = require("ethers");
const ABI = require("./abi.json");

const provider = new ethers.JsonRpcProvider("https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY");
const token = new ethers.Contract("0xYOUR_TOKEN_ADDRESS", ABI, provider);

// Check current status
const isHumpday = await token.isGlobalHumpday();
const isLeapDay = await token.isGlobalLeapDay();
const dayName = await token.getDayName();

console.log(`Today is: ${dayName}`);
console.log(`Is Global Humpday? ${isHumpday}`);
console.log(`Is Leap Day? ${isLeapDay}`);
```

**Output (Example - Wednesday):**
```
Today is: Wednesday
Is Global Humpday? true
Is Leap Day? false
```

### Example 2: Mint Tokens on Wednesday

```javascript
const { ethers } = require("ethers");
const ABI = require("./abi.json");

const provider = new ethers.JsonRpcProvider("https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY");
const wallet = new ethers.Wallet("0xPRIVATE_KEY", provider);
const token = new ethers.Contract("0xYOUR_TOKEN_ADDRESS", ABI, wallet);

try {
  // Attempt to mint
  const tx = await token.humpdayMint();
  const receipt = await tx.wait();
  
  console.log("✓ Mint successful!");
  console.log(`Transaction: ${receipt.hash}`);
  console.log(`Block: ${receipt.blockNumber}`);
  
  // Check balance
  const balance = await token.balanceOf(wallet.address);
  console.log(`Your balance: ${ethers.formatUnits(balance, 18)} MMMMM`);
} catch (error) {
  console.error("✗ Mint failed:", error.reason);
}
```

**Possible Outcomes:**

| Scenario | Error Message |
|----------|---|
| Not a Wednesday or leap day | `HumpdayOnly()` |
| Already minted this week | `AlreadyMinted()` |
| Weekly cap reached | `WeeklyLimitExceeded()` |
| Contract paused | `EnforcedPause()` |
| Success | Transaction receipt returned |

### Example 3: Check Your Minting Status

```javascript
// Get user minting state
const userMinted = await token.userMinted(wallet.address);
console.log(`You minted: ${ethers.formatUnits(userMinted, 18)} MMMMM`);

// 0 = not minted this period
// 1 = already minted (regular Wednesday)
// 5 = already minted (leap day)

if (userMinted.toString() === "0") {
  console.log("✓ Ready to mint");
} else if (userMinted.toString() === ethers.parseUnits("1", 18)) {
  console.log("✗ Already minted 1 token this week");
} else if (userMinted.toString() === ethers.parseUnits("5", 18)) {
  console.log("✗ Already minted 5 tokens on leap day");
}
```

---

## Scenario Walkthrough

### Scenario A: User Minting on Regular Wednesday

**Date/Time:** Wednesday, June 10, 2026, 14:30 UTC  
**Participants:** Alice (EOA)  
**Action:** Alice attempts to mint MMMMM

#### Step 1: Alice Connects to Network

```javascript
const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC);
const alice = new ethers.Wallet(ALICE_PRIVATE_KEY, provider);
const token = new ethers.Contract(TOKEN_ADDRESS, ABI, alice);
```

#### Step 2: Alice Checks Availability

```javascript
const isHumpday = await token.isGlobalHumpday();      // true
const isLeapDay = await token.isGlobalLeapDay();      // false
const dayName = await token.getDayName();              // "Wednesday"
const userMinted = await token.userMinted(alice.address); // 0

console.log(`Can mint? ${isHumpday && userMinted === 0n}`); // true
```

#### Step 3: Alice Mints

```javascript
try {
  console.log("Attempting to mint...");
  const tx = await token.humddayMint();
  
  console.log(`Transaction submitted: ${tx.hash}`);
  const receipt = await tx.wait();
  
  console.log(`✓ Minted successfully at block ${receipt.blockNumber}`);
} catch (error) {
  console.error(`✗ Failed to mint: ${error.reason}`);
}
```

#### Step 4: Verify Mint

```javascript
// Check balance
const balance = await token.balanceOf(alice.address);
console.log(`Balance: ${ethers.formatUnits(balance, 18)} MMMMM`); // "1.0"

// Check user minting status
const minted = await token.userMinted(alice.address);
console.log(`User minted: ${minted.toString()}`); // "1000000000000000000"

// Check weekly state
const state = await token.humpdayState();
console.log(`Weekly minted: ${state.minted.toString()}`); // increased by 1
```

#### Step 5: Alice Tries to Mint Again (Same Week)

```javascript
try {
  const tx = await token.humpdayMint();
  // This will fail
} catch (error) {
  console.error(error.reason); // "AlreadyMinted()"
}
```

---

### Scenario B: Leap Day Event (February 29, 2032)

**Date/Time:** Sunday, February 29, 2032, 12:00 UTC  
**Participants:** Bob (EOA), 100 other users  
**Special:** Leap year with bonus 5-token payout, on a day nowhere near a Wednesday

> This scenario deliberately picks a leap year where Feb 29 is a Sunday, with
> zero overlap with the Tue/Wed/Thu hump-day window. Prior to v1.6.0,
> `humpdayMint()` required `isGlobalHumpday()` to be true before it would even
> check for leap day, so this exact scenario would have reverted with
> `HumpdayOnly()` for every user - the leap-day event was unreachable in
> years like this one. As of v1.6.0, leap day is checked independently of
> Wednesday, so minting succeeds here despite `isGlobalHumpday()` being false.

#### Step 1: Check Leap Day Status

```javascript
const isHumpday = await token.isGlobalHumpday();      // false (Sunday - no overlap with the humpday window)
const isLeapDay = await token.isGlobalLeapDay();      // true (leap day window)
const leapYearCount = 2032 % 4;                        // 0 = leap year

console.log(`Leap day active? ${isLeapDay}`); // true
```

#### Step 2: First User Mints (Bob)

```javascript
const tx1 = await token.connect(bob).humpdayMint();
const receipt1 = await tx1.wait();

const bobBalance = await token.balanceOf(bob.address);
console.log(`Bob minted: ${ethers.formatUnits(bobBalance, 18)} MMMMM`); // "5.0"

const bobMinted = await token.userMinted(bob.address);
console.log(`Bob status: ${ethers.formatUnits(bobMinted, 18)}`); // "5.0"
```

#### Step 3: Second User Mints (Charlie)

```javascript
const tx2 = await token.connect(charlie).humpdayMint();
const receipt2 = await tx2.wait();

const charlieBalance = await token.balanceOf(charlie.address);
console.log(`Charlie minted: ${ethers.formatUnits(charlieBalance, 18)} MMMMM`); // "5.0"

// Check global state (no cap on leap day)
const state = await token.humpdayState();
console.log(`Weekly total: ${ethers.formatUnits(state.minted, 18)}`); // "0" (leap day doesn't count weekly)
```

#### Step 4: 100 Users Mint (Unlimited)

```javascript
// All 100 users can mint 5 tokens each
// No global cap on leap day (unlike regular Wednesday's 555.555 cap)

let totalLeapMints = 0;
for (let i = 0; i < 100; i++) {
  await token.connect(users[i]).humpdayMint();
  totalLeapMints += 5;
}

console.log(`Total leap day mints: ${totalLeapMints} MMMMM`); // 500 (100 users × 5)
console.log(`No cap violated (leap day has unlimited supply)`);
```

#### Step 5: Leap Day Event Ends (March 1, 18:00 UTC)

```javascript
// Simulate time to March 1, 18:00 UTC
await ethers.provider.send("evm_increaseTime", [18 * 3600]); // 18 hours
await ethers.provider.send("evm_mine", []);

const isLeapDayNow = await token.isGlobalLeapDay();
console.log(`Is leap day now? ${isLeapDayNow}`); // false

// New users cannot mint
try {
  await token.connect(newUser).humpdayMint();
} catch (error) {
  console.error(error.reason); // "HumpdayOnly()" - not in leap day window
}
```

---

## Regular Wednesday Minting

### Example: Multi-Week Minting Pattern

**Scenario:** Track Alice's minting over 3 weeks

```
Week 1 (Wed June 12, 2026)
├─ isGlobalHumpday() = true
├─ Alice's userMinted = 0
├─ Alice calls humpdayMint() ✓
├─ Alice receives 1 MMMMM
├─ Weekly state: 1 / 555.555
└─ Alice's userMinted = 1

Week 2 (Wed June 19, 2026)
├─ Block day resets (7 days later)
├─ resetHumpdayLimit() triggered
├─ humpdayState.resetBlock updated
├─ humpdayState.minted reset to 0
├─ Alice's userMinted still = 1 (but treated as "old data")
├─ Alice calls humpdayMint() ✓
├─ Alice receives 1 MMMMM (total: 2)
├─ Weekly state: 1 / 555.555
└─ Alice's userMinted = 1 (updated for new week)

Week 3 (Wed June 26, 2026)
├─ Block day resets again
├─ Same process repeats
├─ Alice calls humpdayMint() ✓
├─ Alice receives 1 MMMMM (total: 3)
└─ Alice's userMinted = 1 (week 3 state)

Result: Alice has 3 MMMMM after 3 weeks
```

### Multiple Users on Same Wednesday

```javascript
// Wednesday June 12, 2026, 15:00 UTC
const state0 = await token.humpdayState();
console.log(`Initial state: ${state0.minted} / 555,555 MMMMM`); // 0 / 555,555

// User 1 mints
await token.connect(user1).humpdayMint();
const state1 = await token.humpdayState();
console.log(`After user1: ${state1.minted} / 555,555 MMMMM`); // 1 / 555,555

// User 2 mints
await token.connect(user2).humpdayMint();
const state2 = await token.humpdayState();
console.log(`After user2: ${state2.minted} / 555,555 MMMMM`); // 2 / 555,555

// ... (repeat for up to 555,555 users)

// User 555,556 attempts to mint (cap exceeded)
try {
  await token.connect(user555556).humpdayMint();
} catch (error) {
  console.error(error.reason); // "WeeklyLimitExceeded()"
}
```

### Weekly Cap Protection

```
Maximum users per week: 555,555 / 1 token = 555,555 users

Example progression:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
User #     | Minted  | Weekly Total | Status
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1          | 1       | 1            | ✓ OK
2          | 1       | 2            | ✓ OK
100        | 1       | 100          | ✓ OK
100,000    | 1       | 100,000      | ✓ OK
555,554    | 1       | 555,554      | ✓ OK (just below cap)
555,555    | 1       | 555,555      | ✓ OK (at cap)
555,556    | 1       | 555,556      | ✗ REJECTED - WeeklyLimitExceeded()
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Exact check: humpdayState.minted + 1e18 > 555.555e18
555,555e18 + 1e18 = 555,556e18 > 555,555e18 = TRUE → REVERT
```

---

## Leap Day Mechanics

### Leap Year Rules

```javascript
// Leap years: divisible by 4, except centuries (divisible by 100)
// unless also divisible by 400

function isLeapYear(year) {
  if (year % 400 === 0) return true;     // 2000 ✓, 2400 ✓
  if (year % 100 === 0) return false;    // 1900 ✗, 2100 ✗
  if (year % 4 === 0) return true;       // 2024 ✓, 2028 ✓
  return false;                           // 2023 ✗, 2026 ✗
}

// Examples:
console.log(isLeapYear(2024)); // true  (2024 / 4 = 506, no remainder)
console.log(isLeapYear(2025)); // false
console.log(isLeapYear(2026)); // false
console.log(isLeapYear(2027)); // false
console.log(isLeapYear(2028)); // true  (2028 / 4 = 507, no remainder)
console.log(isLeapYear(2100)); // false (century, not divisible by 400)
console.log(isLeapYear(2000)); // true  (divisible by 400)
```

### Leap Day Window: Feb 28 18:00 UTC → Mar 1 17:59 UTC

```
Timeline (UTC):
═══════════════════════════════════════════════════════

Feb 27 00:00 UTC  ◄──── 48 hours before
  │
Feb 28 00:00 UTC
  │
Feb 28 17:59 UTC  ◄──── NOT YET (window starts at 18:00)
  │
Feb 28 18:00 UTC  ▼════ LEAP DAY WINDOW OPENS ════▼
  │               (covers UTC+12 to UTC+14)
Feb 29 00:00 UTC  └──── All of leap day UTC
  │
Feb 29 23:59 UTC
  │
Mar 01 00:00 UTC
  │
Mar 01 17:59 UTC  ▲════ LEAP DAY WINDOW CLOSES ════▲
  │               (covers UTC-12 to UTC-1)
Mar 01 18:00 UTC  ◄──── WINDOW CLOSED
  │
Mar 02 00:00 UTC  ◄──── 48 hours after

Total window: 48 hours (18 + 24 + 6)
Rationale: Ensures all timezones (UTC-12 to UTC+14) can participate
```

### Who Can Mint During Leap Day?

```
Any EOA, unlimited times (up to 5 tokens each)

NOT LIMITED BY:
  ✗ Global weekly cap (555,555 tokens)
  ✗ Per-week limit (can mint unlimited in single leap day)

LIMITED BY:
  ✓ Per-user lifetime limit (5 tokens per leap day event)
  ✓ Pause status (if paused, cannot mint)

Example: 1 million users × 5 tokens = 5 million MMMMM during leap day
(vs regular Wednesday cap of 555,555)
```

### Leap Day Scenario: Feb 29, 2024

```javascript
// Leap Day 2024 (2024 % 4 === 0, so leap year)

// Check status
const year = 2024;
const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
console.log(`${year} is leap year? ${isLeapYear}`); // true

// Feb 28, 2024, 19:00 UTC (within window: 18:00-23:59)
const isLeapDay1 = await token.isGlobalLeapDay(); // true
const canMint1 = isLeapDay1 && day === 28 && hour >= 18;
console.log(`Feb 28 19:00 UTC - Can mint? ${canMint1}`); // true

// Feb 29, 2024, 12:00 UTC (full leap day)
const isLeapDay2 = await token.isGlobalLeapDay(); // true
console.log(`Feb 29 12:00 UTC - Can mint? true`); // true

// Mar 01, 2024, 10:00 UTC (within window: 00:00-17:59)
const isLeapDay3 = await token.isGlobalLeapDay(); // true
const canMint3 = day === 1 && hour < 18;
console.log(`Mar 01 10:00 UTC - Can mint? ${canMint3}`); // true

// Mar 01, 2024, 19:00 UTC (after window closes)
const isLeapDay4 = await token.isGlobalLeapDay(); // false
console.log(`Mar 01 19:00 UTC - Can mint? false`); // false
```

---

## Pause/Unpause Workflows

### Workflow 1: Emergency Pause with 48-Hour Notice

**Scenario:** Owner detects security issue and initiates emergency pause

#### Timeline

```
Time: T+0 (Now)
├─ Owner calls requestPause()
├─ pauseScheduledTime = T + 48 hours
├─ Event emitted: PauseScheduled(T + 48 hours)
├─ Users receive notification
├─ Minting STILL WORKS (48-hour grace period)
└─ emit: PauseScheduled

Time: T+12 hours
├─ Users withdraw funds (optional)
├─ Owner monitors situation
└─ Minting still available

Time: T+24 hours
├─ Users continue withdrawing
├─ 24 hours remaining
└─ Minting still available

Time: T+48 hours
├─ Grace period ends
├─ Anyone calls executePause()
├─ pauseScheduledTime = 0 (cleared)
├─ paused() = true (NOW paused)
├─ ALL MINTING BLOCKED
└─ emit: PauseExecuted
```

### Example: Owner Initiates Pause

```javascript
// Time: 14:00 UTC Monday
const owner = signers[0];
const token = new ethers.Contract(TOKEN_ADDRESS, ABI, owner);

console.log("📋 Initiating emergency pause...");

// Step 1: Request pause
const tx1 = await token.requestPause();
const receipt1 = await tx1.wait();
console.log(`✓ Pause requested at block ${receipt1.blockNumber}`);

// Check state
const scheduledTime = await token.pauseScheduledTime();
console.log(`  Scheduled for: ${new Date(scheduledTime * 1000).toUTC String()}`);
console.log(`  (48 hours from now)`);

// Minting still works
const isHumpdayNow = await token.isGlobalHumpday();
if (isHumpdayNow) {
  const tx = await token.connect(user).humpdayMint();
  console.log(`✓ User still able to mint during 48-hour period`);
}

// Step 2: Wait 48 hours
console.log("⏳ Waiting 48 hours...");
await ethers.provider.send("evm_increaseTime", [48 * 3600]);
await ethers.provider.send("evm_mine", []);

// Step 3: Execute pause
const tx2 = await token.executePause();
const receipt2 = await tx2.wait();
console.log(`✓ Pause executed at block ${receipt2.blockNumber}`);

// Check state
const isPausedNow = await token.paused();
console.log(`  Contract paused? ${isPausedNow}`); // true

// Minting now blocked
try {
  await token.connect(user).humpdayMint();
} catch (error) {
  console.log(`✓ Minting blocked: ${error.reason}`); // "EnforcedPause()"
}
```

### Workflow 2: Owner Changes Mind (Cancel Pause)

```javascript
// Time: T+12 hours (24 hours remaining)

console.log("🔄 Canceling pause request...");

const tx = await token.cancelPauseRequest();
await tx.wait();

const scheduledTime = await token.pauseScheduledTime();
console.log(`Scheduled time cleared: ${scheduledTime === 0n}`); // true

// Pause will NOT happen
console.log("✓ Pause canceled, contract will remain active");
```

### Workflow 3: Full Pause → Unpause Cycle

```javascript
// === PAUSE PHASE ===

// Step 1: Request pause
await token.requestPause();
console.log("⏳ Pause scheduled (48 hours)");

// Step 2: Wait and execute
await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
await ethers.provider.send("evm_mine", []);
await token.executePause();
console.log("✓ Contract paused");

// Verify paused
console.log(`Paused? ${await token.paused()}`); // true

// === UNPAUSE PHASE ===

// Step 3: Request unpause
await token.requestUnpause();
console.log("⏳ Unpause scheduled (48 hours)");

// Step 4: Wait and execute
await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
await ethers.provider.send("evm_mine", []);
await token.executeUnpause();
console.log("✓ Contract unpaused");

// Verify unpaused
console.log(`Paused? ${await token.paused()}`); // false

// Minting works again
await token.connect(user).humpdayMint();
console.log("✓ Minting re-enabled");
```

---

## Common Mistakes

> **Note (v1.6.0):** the `tx.origin == msg.sender` / `OnlyEOA()` check
> described in earlier versions of this doc has been **removed**.
> `humpdayMint()` is now callable from a smart contract (e.g. a Safe or
> ERC-4337 account) just like from an EOA - see CHANGELOG.md.

### ❌ Mistake 1: Trying to Mint Twice in One Week

```javascript
// Day 1 (Wednesday): First mint succeeds
await token.connect(alice).humpdayMint();
console.log(`Balance: 1 MMMMM`);

// Day 2 (Wednesday same week): Second mint fails
try {
  await token.connect(alice).humpdayMint();
} catch (error) {
  console.error(`Error: ${error.reason}`); // "AlreadyMinted()"
}

// Day 8 (Next Wednesday): Mint succeeds (week reset)
await ethers.provider.send("evm_increaseTime", [7 * 24 * 3600]);
await ethers.provider.send("evm_mine", []);
await token.connect(alice).humpdayMint();
console.log(`Balance: 2 MMMMM`); // ✓ Works
```

### ❌ Mistake 2: Minting on Wrong Day

```javascript
// Thursday (NOT Wednesday or leap day)
const isHumpday = await token.isGlobalHumpday();     // false
const isLeapDay = await token.isGlobalLeapDay();     // false

try {
  await token.connect(user).humpdayMint();
} catch (error) {
  console.error(`Error: ${error.reason}`); // "HumpdayOnly()"
}

// ✓ Solution: Check before minting
if (isHumpday || isLeapDay) {
  await token.humpdayMint();
} else {
  console.log("Cannot mint today. Try on Wednesday or leap day.");
}
```

### ❌ Mistake 3: Expecting Instant Pause

```javascript
// WRONG: Expecting immediate pause
await token.requestPause();
console.log(`Paused? ${await token.paused()}`); // false - NOT YET!

// ✓ CORRECT: 48-hour delay required
await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
await ethers.provider.send("evm_mine", []);
await token.executePause();
console.log(`Paused? ${await token.paused()}`); // true - NOW paused
```

### ❌ Mistake 4: Transacting with Wrong Key

```javascript
// ✗ WRONG: Using hardcoded private key
const wallet = new ethers.Wallet("0x123abc...", provider);

// ✓ CORRECT: Use environment variable
const privateKey = process.env.SEPOLIA_PRIVATE_KEY;
if (!privateKey) throw new Error("Set SEPOLIA_PRIVATE_KEY in .env.local");
const wallet = new ethers.Wallet(privateKey, provider);
```

---

## Troubleshooting

### Q1: "HumpdayOnly()" Error

**Cause:** Not Wednesday or leap day  
**Solution:** Wait for next Wednesday or leap day event

```javascript
// Check first
const isHumpday = await token.isGlobalHumpday();
const isLeapDay = await token.isGlobalLeapDay();
const dayName = await token.getDayName();

console.log(`Today: ${dayName}`);
if (!isHumpday && !isLeapDay) {
  console.log("Mint only available on Wednesdays or February 29");
}
```

### Q3: "AlreadyMinted()" Error

**Cause:** User already minted this week  
**Solution:** Wait until next Wednesday (automatic reset)

```javascript
// Check minting status
const userMinted = await token.userMinted(wallet.address);

if (userMinted.toString() !== "0") {
  console.log("Already minted this week. Try next Wednesday.");
}
```

### Q4: "WeeklyLimitExceeded()" Error

**Cause:** Weekly 555.555 token cap reached  
**Solution:** Try minting later (after weekly reset Wednesday)

```javascript
// Check weekly state
const state = await token.humpdayState();
const minted = parseInt(state.minted);
const cap = 555_555e18;

if (minted >= cap) {
  console.log(`Weekly cap reached (${minted}/${cap} MMMMM)`);
  console.log("Wait until next Wednesday for reset.");
}
```

### Q5: "EnforcedPause()" Error

**Cause:** Contract is paused  
**Solution:** Wait for owner to unpause (48-hour delay)

```javascript
// Check pause status
const isPaused = await token.paused();

if (isPaused) {
  console.log("Contract is paused. Minting unavailable.");
  console.log("Wait for owner to executeUnpause()");
}
```

### Q6: "Unpause delay not yet reached"

**Cause:** Trying to execute unpause before 48 hours  
**Solution:** Wait full 48 hours before calling executeUnpause()

```javascript
// Check when unpause will be ready
const unpauseTime = await token.unpauseScheduledTime();
const now = Math.floor(Date.now() / 1000);
const waitSeconds = unpauseTime - now;

if (waitSeconds > 0) {
  const hours = Math.ceil(waitSeconds / 3600);
  console.log(`Unpause available in ${hours} hours`);
} else {
  await token.executeUnpause();
  console.log("✓ Unpause executed");
}
```

### Q7: Transaction Failed (Insufficient Gas)

**Cause:** Gas limit too low  
**Solution:** Increase gas limit

```javascript
// Manual gas configuration
const tx = await token.connect(user).humpdayMint({
  gasLimit: ethers.toBigInt(150000) // Increase from default 100000
});
```

### Q8: "Network Error: fetch failed"

**Cause:** RPC endpoint unreachable  
**Solution:** Check network connectivity and RPC URL

```javascript
// Test RPC
const provider = new ethers.JsonRpcProvider(RPC_URL);
const blockNumber = await provider.getBlockNumber();
console.log(`Connected to block ${blockNumber}`);
```

---

## Advanced Scenarios

### Scenario: Peak Participation Day (Regular Wednesday)

**Conditions:** All 555,555 slots filled in first 10 minutes

```
Time: Wed 12:00:00 UTC
├─ Block 1: User 1 mints (1/555,555)
├─ Block 2: User 2 mints (2/555,555)
├─ ...
├─ Block 555,555: User 555,555 mints (555,555/555,555) ✓
└─ Block 555,556: User 555,556 attempts mint → WeeklyLimitExceeded()
```

**Gas Costs:** 555,555 × 100,000 gas = ~55.5 million gas  
**Network Impact:** Depends on Sepolia block gas limit (typically 30M per block)

### Scenario: Leap Day Popularity (Feb 29, 2028)

```
Leap Day Participants: 10 million users (theoretical maximum)
Tokens Minted: 10M × 5 = 50 million MMMMM
Supply Created: Single event = 50M (vs 555K normal week)

Implications:
├─ No global cap (all users can mint full 5 tokens)
├─ Only per-user limit (5 tokens max)
├─ Higher than normal supply inflation
└─ Special event mechanics active
```

---

## Summary

| Feature | Regular Wednesday | Leap Day |
|---------|---|---|
| When | Every Wed (global) | Feb 29 ±18 hrs |
| Who | Any EOA | Any EOA |
| Per-User | 1 token | 5 tokens |
| Global Cap | 555,555 tokens | Unlimited |
| Per-User Limit | 1 per week | 5 per leap year |
| Event Frequency | 52/year | 1/4 years |
| Timelock | N/A | N/A |

