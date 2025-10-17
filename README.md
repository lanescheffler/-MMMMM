# MikeMikeMikeMikeMikesToken (MMMMM)

**MMMMM** is a unique, time-based ERC-20 token that introduces gamified minting mechanics. Designed with limited minting windows, built-in scarcity, and event-based transparency, it's ideal for creative communities, collectibles, and seasonal reward systems.

---

## 📋 Overview
- **Name:** MikeMikeMikeMikeMikesToken
- **Symbol:** MMMMM
- **Decimals:** 18
- **Network:** Ethereum-compatible (tested on Remix, ready for mainnet or testnet deployment)
- **Token Type:** ERC20 (OpenZeppelin Standard)

---

## 🧠 Key Features

### 🔁 Humpday Minting
- **Minting allowed only on Wednesdays** (a.k.a. Humpday).
- Each address can mint **1 token per Wednesday**.
- **Daily minting cap:** 555.555 tokens across all users.

### 📅 Leap Day Bonus
- On **February 29 (Leap Day)**, addresses can mint **up to 5 tokens**.
- There is **no total supply cap** for Leap Day.

### 🌍 Global Time Support
- **All time logic is UTC-based** using `block.timestamp`.
- **Global Humpday Window:** Minting is allowed from **Tuesday 6 PM UTC to Thursday 6 PM UTC**, ensuring users from any timezone can mint during their local Wednesday.
- **Global Leap Day Window:** On leap years, bonus minting is available from **Feb 28, 6 PM UTC to March 1, 6 PM UTC**, ensuring everyone can participate regardless of region.

### 👑 Owner Privileges
- The owner (deployer) can mint **555.555 tokens once**.
- Contract includes `pause()` and `unpause()` controls for emergencies.

### 🔐 Security Features
- `onlyEOA`: Prevents contracts from minting (anti-bot measure).
- `nonReentrant`: Reentrancy guard on mint functions.
- `Pausable`: Circuit breaker for admin.
- `notAlreadyMinted`: Ensures one-time owner mint.

### 📡 Event Logging
- All mint events emit a `TokensMinted` log for transparency.
- Off-chain tools (like The Graph or Ethers.js) can build leaderboards.

---

## 🔢 Variables Explained

### Constants
- `HUMP_DAY_LIMIT`: 555.555 tokens (with 18 decimals). Weekly global cap.
- `REGULAR_MINT`: 1 token per user on standard Humpdays.
- `LEAP_MINT`: 5 tokens per user on Leap Day.

### State Variables
- `humpdayMinted`: Total tokens minted so far this Humpday.
- `lastHumpday`: Timestamp of last successful Humpday reset.
- `humpdayResetBlock`: Tracks what day the reset occurred.
- `userMinted`: Mapping of how many tokens each address has minted this week.
- `ownerMinted`: Flag to ensure the one-time owner mint can’t happen twice.

---

## 🧪 How to Test
Use Remix IDE with the Solidity Unit Testing plugin. The contract has tests for:
- Owner minting
- Pause/unpause
- Versioning
- Time-based logic (isHumpday, isLeapDay)

> Remix test file: `remix-tests/token_test.sol`

---

## ⚙️ Functions

### Public:
- `humpdayMint(address to)` – Mint 1 token on Wednesday, 5 on Leap Day.
- `ownerMint()` – One-time mint of 555.555 tokens by owner.
- `pause()` / `unpause()` – Pause or resume contract minting.
- `isGlobalHumpday()` – Check if within the 48-hour global Humpday window.
- `isGlobalLeapDay()` – Check if within the global Leap Day window.
- `getDayName()` – Returns the current weekday (UTC).
- `version()` – Returns contract version string.

### Events:
- `TokensMinted(address user, uint256 amount, bool isLeapDay)`
- `OwnerMinted(address owner, uint256 amount)`
- `HumpdayReset(uint256 newBlock)`

---

## 🧠 Future Ideas
- 🔍 Mint leaderboard from `TokensMinted` events
- 💥 Burn-to-mint or streak-based reward mechanics
- 🎮 Community challenges or token-gated content

---

## 📜 License
MIT — Open source for use, learning, remixing, and building.

---

## 🤝 Author
Created by [Michael Scheffler](https://github.com/lanescheffler)

Have fun, mint responsibly, and embrace the Hump 🐪

