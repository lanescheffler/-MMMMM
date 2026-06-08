# MMMMM Token (MikeMikeMikeMikeMikesToken)

**Version:** 1.3.0  
**Status:** Production-Ready for Sepolia Testnet  
**Network:** Sepolia Testnet (Primary), Ethereum Mainnet (Configured)

---

## Overview

MMMMM is a time-gated gamified ERC20 token featuring:

- **Weekly Wednesday Minting** - Global Wednesday detection (UTC-12 to UTC+14) with 555.555 token weekly cap
- **Leap Day Special Event** - 5 tokens per user on February 29 (±18-hour window) with no global cap
- **48-Hour Timelock** - Emergency pause/unpause mechanism with 2-day delay to prevent instant freezing
- **Ownership Safety** - Two-step ownership transfer (Ownable2Step) to prevent accidental loss
- **Reentrancy Protection** - Non-reentrant guards on all minting functions
- **Pausable Mechanics** - Contract-wide pause capability with 48-hour timelock

---

## Quick Start

### Prerequisites
- Node.js v18+, npm
- Sepolia testnet RPC endpoint
- Sepolia ETH for gas

### Installation & Testing

```bash
# Install dependencies
npm install

# Run 75 comprehensive tests (100% passing)
npx hardhat test

# Deploy to Sepolia (see DEPLOYMENT.md)
node scripts/deploy-sepolia.ts
```

---

## Token Details

| Property | Value |
|----------|-------|
| Name | MikeMikeMikeMikeMikesToken |
| Symbol | MMMMM |
| Decimals | 18 |
| Network | Sepolia Testnet |
| Bootstrap Supply | 555.555 tokens |
| Regular Weekly Cap | 555.555 tokens/week |
| Per-User Weekly | 1 token |
| Leap Day Per-User | 5 tokens |

---

## Minting Mechanics

### Regular Wednesday Minting
- **When:** Every Wednesday globally (covers UTC-12 to UTC+14)
- **Who:** Any EOA, once per week
- **Amount:** 1 token
- **Global Cap:** 555.555 tokens/week

```typescript
// Mint on Wednesday (if available)
await token.connect(user).humpdayMint();
```

### Leap Day Special Event
- **When:** February 29 ±18 hours (Feb 28 18:00 → Mar 1 17:59 UTC)
- **Who:** Any EOA, once per leap year
- **Amount:** 5 tokens
- **Global Cap:** Unlimited

```typescript
// Mint during leap day window (if it's a leap year)
await token.connect(user).humpdayMint();
```

### Owner Bootstrap
- **Amount:** 555.555 tokens (one-time)
- **Who:** Owner only

```typescript
await token.ownerMint();
```

---

## Security Features

### 1. **Ownable2Step**
Prevents accidental ownership loss through two-step verification.

```typescript
await token.transferOwnership(newOwner);
await token.connect(newOwner).acceptOwnership();
```

### 2. **48-Hour Pause Timelock**
Emergency pause with governance-friendly delay.

```typescript
// Request pause (takes effect in 48 hours)
await token.requestPause();

// Cancel before execution
await token.cancelPauseRequest();

// Execute after 48 hours (anyone can trigger)
await token.executePause();

// Same for unpause
await token.requestUnpause();
await token.executeUnpause();
```

### 3. **Reentrancy Protection**
All minting protected with nonReentrant guards.

### 4. **EOA-Only Minting**
Smart contracts cannot exploit minting via `tx.origin == msg.sender` check.

---

## Project Structure

```
contracts/
├── mikeMikeMikeMikeMikesToken.sol    # Main ERC20 token
└── dateTime/                         # DateTime helper
    └── BokkyPooBahsDateTimeLibrary.sol

test/
├── MikeMikeMikeMikeMikesToken.ts     # TypeScript tests (75 tests)
└── ../tests/token_test.sol          # Solidity tests (25+ tests)

scripts/
├── deploy-sepolia.ts                # Production deployment
├── deploy_with_ethers.ts            # Ethers.js example
└── deploy_with_web3.ts              # Web3.js example

docs/
├── DEPLOYMENT.md                    # Sepolia deployment guide
├── IMPROVEMENTS_COMPLETED.md        # Phase 1 changelog
└── ARCHITECTURE.md                  # Detailed architecture

hardhat.config.ts                    # Build configuration
.env.local.example                   # Environment template
```

---

## Functions

### Public Minting
```typescript
function humpdayMint() public nonReentrant whenNotPaused
function ownerMint() public onlyOwner nonReentrant whenNotPaused
```

### View Functions
```typescript
function isGlobalHumpday() public view returns (bool)
function isGlobalLeapDay() public view returns (bool)
function getDayName() public view returns (string memory)
function version() public pure returns (string memory) // "1.3.0"
```

### Pause Management (Owner)
```typescript
function requestPause() external onlyOwner
function cancelPauseRequest() external onlyOwner
function requestUnpause() external onlyOwner
function cancelUnpauseRequest() external onlyOwner
```

### Pause Execution (Anyone)
```typescript
function executePause() external
function executeUnpause() external
```

---

## Testing

### Run All Tests (75 tests, 100% passing)

```bash
npx hardhat test
```

### Test Coverage Breakdown

- **Core Minting:** 10 tests
- **Pause Timelock:** 20 tests
- **Access Control:** 8 tests
- **DateTime Detection:** 6 tests
- **Leap Day Mechanics:** 5 tests
- **Error Paths:** 10 tests
- **State Consistency:** 8 tests
- **Edge Cases:** 8 tests

### Individual Test Suites

```bash
# Run specific suite
npx hardhat test --grep "HumpdayMint"
npx hardhat test --grep "Pause"
npx hardhat test --grep "Access Control"
```

---

## Network Configuration

### Sepolia Testnet
```typescript
sepolia: {
  url: process.env.SEPOLIA_RPC_URL,
  accounts: [process.env.SEPOLIA_PRIVATE_KEY],
}
```

**Faucets:**
- [Sepolia Faucet](https://sepoliafaucet.com)
- [Alchemy Faucet](https://www.alchemy.com/faucets/ethereum-sepolia)

### Ethereum Mainnet (Configured)
```typescript
mainnet: {
  url: process.env.MAINNET_RPC_URL,
  accounts: [process.env.MAINNET_PRIVATE_KEY],
}
```

---

## Environment Setup

1. **Copy template:**
   ```bash
   cp .env.local.example .env.local
   ```

2. **Configure .env.local:**
   ```env
   SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
   SEPOLIA_PRIVATE_KEY=0x...
   ETHERSCAN_API_KEY=YOUR_KEY
   ```

See [.env.local.example](.env.local.example) for detailed instructions.

---

## Deployment

For detailed deployment instructions, see [DEPLOYMENT.md](./DEPLOYMENT.md).

Quick deploy:
```bash
node scripts/deploy-sepolia.ts
```

---

## Documentation

- [**ARCHITECTURE.md**](./ARCHITECTURE.md) - Detailed technical architecture
- [**TOKEN_MECHANICS.md**](./TOKEN_MECHANICS.md) - Examples and scenarios
- [**DEPLOYMENT.md**](./DEPLOYMENT.md) - Sepolia deployment guide
- [**IMPROVEMENTS_COMPLETED.md**](./IMPROVEMENTS_COMPLETED.md) - Phase 1 changelog

---

## Events

### Minting Events
```solidity
event TokensMinted(address indexed user, uint256 amount, bool isLeapDay);
event OwnerMinted(address indexed owner, uint256 amount);
```

### Pause Events
```solidity
event PauseScheduled(uint256 scheduledTime);
event PauseCanceled();
event PauseExecuted(uint256 executionTime);
event UnpauseScheduled(uint256 scheduledTime);
event UnpauseCanceled();
event UnpauseExecuted(uint256 executionTime);
```

---

## Error Handling

### Custom Errors
```solidity
error OnlyEOA();              // Must be externally owned account
error AlreadyMinted();        // User already minted this period
error HumpdayOnly();          // Not Wednesday or leap day
error LeapLimitExceeded();    // Exceeds 5 token leap day limit
error WeeklyLimitExceeded();  // Exceeds 555.555 token weekly cap
```

### Standard Errors
- `EnforcedPause` - Operation blocked by pause
- `OwnableUnauthorizedAccount` - Insufficient permissions

---

## Gas Costs

| Operation | Gas |
|-----------|-----|
| ownerMint() | ~75,000 |
| humpdayMint() | ~85-100,000 |
| requestPause() | ~50,000 |
| executePause() | ~60,000 |

---

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.3.0 | 2026-06-07 | Production-ready: Ownable2Step, 48-hour timelock, 75 tests |
| 1.2.0 | 2026-06-06 | Security audit fixes |
| 1.0.0 | 2026-06-05 | Initial release |

---

## License

MIT

---

## Support

- 📖 Check [DEPLOYMENT.md](./DEPLOYMENT.md) for deployment help
- 🧪 Review [test/MikeMikeMikeMikeMikesToken.ts](./test/MikeMikeMikeMikeMikesToken.ts) for usage examples
- 💬 Open an issue on GitHub
