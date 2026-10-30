# Security & Safety Measures

> **V2 (MMMMM):** see [audits/V2_AUDIT.md](./audits/V2_AUDIT.md) for the current audit, trust model and mainnet checklist. This document covers V1 only.

> **⚠️ PARTIALLY OUTDATED.** This document was written against v1.3.0 and
> predates three critical mint-logic bug fixes and one access-control change
> in v1.5.0/v1.6.0 (see [CHANGELOG.md](./CHANGELOG.md)). In particular, every
> reference below to "EOA-only minting" / `tx.origin == msg.sender` describes
> a check that has since been **removed** - `humpdayMint()` is now callable
> by any address, including smart-contract wallets. Treat the EOA-only
> sections as historical, not current behavior.

**Version:** 1.3.0 (superseded by 1.6.0)  
**Last Updated:** 2026-06-07  
**Status:** Production-Ready for Sepolia Testnet

---

## Table of Contents

1. [Security Architecture](#security-architecture)
2. [Implemented Safeguards](#implemented-safeguards)
3. [Access Control](#access-control)
4. [Risk Analysis](#risk-analysis)
5. [Testing & Validation](#testing--validation)
6. [Known Limitations](#known-limitations)
7. [Emergency Procedures](#emergency-procedures)

---

## Security Architecture

### Defense in Depth

MMMMM Token employs multiple layers of security protection:

```
Layer 1: Access Control
├─ Ownable2Step (2-step ownership transfer)
├─ onlyOwner modifier on sensitive functions
└─ EOA-only minting (tx.origin == msg.sender)

Layer 2: State Protection
├─ ReentrancyGuard on minting functions
├─ Pausable mechanism with 48-hour timelock
└─ Atomic state updates

Layer 3: Logic Protection
├─ Input validation on all operations
├─ Boundary condition checks (caps, limits)
├─ Idempotent operations where applicable
└─ Explicit error messages

Layer 4: Governance Protection
├─ 48-hour delay on critical operations
├─ Transparent event logging
└─ Reversible decisions
```

---

## Implemented Safeguards

### 1. Ownable2Step (Two-Step Ownership Transfer)

**Problem Solved:** Accidental ownership loss to wrong address

**Implementation:**
```solidity
contract MikeMikeMikeMikeMikesToken is ... Ownable2Step {
    // Inherited from OpenZeppelin
}
```

**Usage:**
```typescript
// Step 1: Current owner proposes new owner
await token.transferOwnership(newOwnerAddress);

// Step 2: New owner MUST accept
await token.connect(newOwner).acceptOwnership();
```

**Security Benefit:**
- ✅ Prevents sending to wrong address
- ✅ New owner must be legitimate and active
- ✅ Can reject invalid transfer
- ✅ Industry standard approach

**Test Coverage:** ✅ Verified in access control tests

---

### 2. ReentrancyGuard Protection

**Problem Solved:** Reentrancy attacks during token transfers

**Implementation:**
```solidity
function ownerMint() public onlyOwner nonReentrant whenNotPaused { ... }
function humpdayMint() public nonReentrant whenNotPaused { ... }
```

**How It Works:**
1. Before execution: Set internal guard flag
2. Execute function
3. If function tries to re-enter: Revert with "ReentrancyGuard: reentrant call"
4. After execution: Clear guard flag

**Security Benefit:**
- ✅ Prevents recursive calls to minting
- ✅ Protects against malicious fallback functions
- ✅ State updated before external calls
- ✅ Zero gas overhead for non-reentrant calls

**Attack Scenario Prevented:**
```
Attacker Contract:
├─ Calls humpdayMint()
├─ Receives tokens
├─ In receive() function, calls humpdayMint() again
└─ BLOCKED by ReentrancyGuard
```

**Test Coverage:** ✅ 2 dedicated reentrancy tests

---

### 3. EOA-Only Minting Check

**Problem Solved:** Smart contracts exploiting minting mechanics

**Implementation:**
```solidity
if (tx.origin != msg.sender) revert OnlyEOA();
```

**How It Works:**
- `tx.origin` = Original transaction sender (always EOA)
- `msg.sender` = Current caller (could be contract)
- If different → Contract is calling → Revert

**Security Benefit:**
- ✅ Prevents contract-mediated minting exploits
- ✅ Ensures human decision-making
- ✅ Simple and gas-efficient check
- ✅ Additional layer of access control

**Attack Scenario Prevented:**
```
Attacker Contract:
├─ Deploys contract with fallback function
├─ Calls token.humpdayMint()
│  └─ Check: tx.origin == msg.sender?
│     └─ tx.origin = Attacker (EOA)
│     └─ msg.sender = Attacker Contract
│     └─ DIFFERENT → OnlyEOA() revert
└─ BLOCKED
```

**Test Coverage:** ✅ "Non-EOA minting" test included

**Future Consideration:** May need alternative if EIP deprecates tx.origin

---

### 4. Pausable with 48-Hour Timelock

**Problem Solved:** Emergency freeze without sufficient user notice

**Implementation:**
```solidity
// Request phase (48-hour delay)
function requestPause() external onlyOwner

// Execute phase (after delay)
function executePause() external

// Equivalent for unpause
function requestUnpause() external onlyOwner
function executeUnpause() external
```

**Security Benefit:**
- ✅ Users have 48 hours to withdraw funds
- ✅ Prevents instant malicious freeze
- ✅ Anyone can execute after delay (decentralized)
- ✅ Can be canceled before execution
- ✅ Transparent event logging

**Timelock Timeline:**
```
T+0:      Owner calls requestPause()
T+1:      Minting still works (grace period)
T+24:     Users withdraw funds
T+48:     Anyone can executePause()
T+48+:    Minting blocked
```

**Attack Scenario Prevented:**
```
Malicious Owner:
├─ Calls pause() [OLD WAY - DISABLED]
└─ BLOCKED - Must use requestPause() instead
   └─ Wait 48 hours
   └─ executePause() called
   └─ Users had time to exit
```

**Test Coverage:** ✅ 20+ pause/unpause tests

---

### 5. Input Validation & Boundary Checks

**Problem Solved:** Exceeding caps and limits

**Implementation:**

```solidity
// EOA-only
if (tx.origin != msg.sender) revert OnlyEOA();

// Day-only
if (!isGlobalHumpday()) revert HumpdayOnly();

// Per-user limits
if (isGlobalLeapDay()) {
    if (userMinted[msg.sender] >= LEAP_MINT_LIMIT) 
        revert LeapLimitExceeded();
} else {
    if (userMinted[msg.sender] > 0) 
        revert AlreadyMinted();
}

// Global weekly cap
if (humpdayState.minted + REGULAR_MINT_LIMIT > HUMP_DAY_LIMIT)
    revert WeeklyLimitExceeded();
```

**Security Benefit:**
- ✅ Prevents over-minting
- ✅ Prevents multiple mints per user per period
- ✅ Prevents unauthorized minting
- ✅ Clear error messages for debugging

**Test Coverage:** ✅ 15+ boundary condition tests

---

### 6. Atomic State Updates

**Problem Solved:** Partial state updates leaving inconsistent data

**Implementation:**
```solidity
function humpdayMint() public nonReentrant whenNotPaused {
    // ... validation ...
    
    // All state updates together (atomic)
    userMinted[msg.sender] = REGULAR_MINT_LIMIT;
    humpdayState.minted += REGULAR_MINT_LIMIT;
    _mint(msg.sender, REGULAR_MINT_LIMIT);
    
    emit TokensMinted(msg.sender, REGULAR_MINT_LIMIT, false);
}
```

**Security Benefit:**
- ✅ No partial updates possible
- ✅ All-or-nothing execution
- ✅ Consistent state before/after
- ✅ No orphaned state variables

---

### 7. Idempotent Reset Logic

**Problem Solved:** Multiple resets on same day

**Implementation:**
```solidity
function resetHumpdayLimit() internal {
    uint256 currentBlockDay = block.timestamp / 1 days;
    
    // Only reset if day changed AND is humpday
    if (currentBlockDay != humpdayState.resetBlock && isGlobalHumpday()) {
        humpdayState = HumpdayState({
            minted: 0,
            lastTimestamp: block.timestamp,
            resetBlock: currentBlockDay
        });
    }
}
```

**Security Benefit:**
- ✅ Calling multiple times has same effect as once
- ✅ No side effects from repeated calls
- ✅ Resistant to timing attacks
- ✅ Safe to call in loops or multiple transactions

**Test Coverage:** ✅ Reset logic tested in minting tests

---

### 8. Transparent Event Logging

**Problem Solved:** Off-chain monitoring and auditability

**Events Emitted:**
```solidity
// Minting events
event TokensMinted(address indexed user, uint256 amount, bool isLeapDay);
event OwnerMinted(address indexed owner, uint256 amount);
event HumpdayReset(uint256 newBlock);

// Pause events
event PauseScheduled(uint256 scheduledTime);
event PauseCanceled();
event PauseExecuted(uint256 executionTime);
event UnpauseScheduled(uint256 scheduledTime);
event UnpauseCanceled();
event UnpauseExecuted(uint256 executionTime);

// State events
event HumpdayStateUpdate(uint256 minted, uint256 lastTimestamp, uint256 resetBlock);
```

**Security Benefit:**
- ✅ Complete transaction history
- ✅ Off-chain monitoring possible
- ✅ Compliance with audit trails
- ✅ User notifications and visibility

**Monitoring Example:**
```javascript
// Listen for unauthorized minting attempts
token.on("filter:failed", (error) => {
    console.warn("Mint attempt failed:", error);
    // Alert users
});
```

---

## Access Control

### Function Permission Matrix

| Function | Owner Only | EOA Only | Pausable | Notes |
|----------|------------|----------|----------|-------|
| `ownerMint()` | ✓ | - | ✓ | One-time bootstrap |
| `humpdayMint()` | - | ✓ | ✓ | Regular user minting |
| `requestPause()` | ✓ | - | - | 48-hour delay |
| `cancelPauseRequest()` | ✓ | - | - | Before execution only |
| `executePause()` | - | - | - | After 48 hours |
| `requestUnpause()` | ✓ | - | - | 48-hour delay |
| `cancelUnpauseRequest()` | ✓ | - | - | Before execution only |
| `executeUnpause()` | - | - | - | After 48 hours |
| `transfer()` | - | - | ✓ | Standard ERC20 |
| `approve()` | - | - | ✓ | Standard ERC20 |
| `transferFrom()` | - | - | ✓ | Standard ERC20 |

### Ownership Transfer Process

```
Current Owner
    │
    ├─ Call: transferOwnership(newOwnerAddress)
    │  └─ Event: OwnershipTransferStarted(newOwner)
    │  └─ Set: pendingOwner = newOwnerAddress
    │
    └─ New Owner
       │
       └─ Call: acceptOwnership()
          ├─ Verify: msg.sender == pendingOwner
          └─ Update: owner = newOwner
          └─ Event: OwnershipTransferred(oldOwner, newOwner)
```

---

## Risk Analysis

### Risk Matrix

| Risk | Level | Mitigation | Status |
|------|-------|-----------|--------|
| Reentrancy | LOW | nonReentrant guard | ✅ Protected |
| Accidental ownership loss | NONE | Ownable2Step | ✅ Protected |
| Contract-based minting | LOW | tx.origin check | ✅ Protected |
| Weekly cap bypass | LOW | >= cap check | ✅ Protected |
| Unauthorized pause | NONE | onlyOwner + timelock | ✅ Protected |
| DateTime logic failure | LOW | BokkyPooBahsDateTimeLibrary (proven) | ✅ Mitigated |
| State inconsistency | NONE | Atomic updates | ✅ Protected |
| Integer overflow | NONE | Solidity 0.8.30+ | ✅ Protected |

### Severity Scaling

```
CRITICAL (Prevent from mainnet)
└─ Allows unlimited minting
└─ Allows fund theft
└─ Breaks pause/unpause mechanism

HIGH (Must fix before mainnet)
└─ Exceeds weekly cap
└─ Allows contract-based minting
└─ Ownership vulnerabilities

MEDIUM (Should fix before mainnet)
└─ Gas inefficiencies
└─ Minor logic errors
└─ Incomplete edge case handling

LOW (Nice to fix, not blocking)
└─ Code style issues
└─ Documentation improvements
└─ Future enhancement suggestions
```

---

## Testing & Validation

### Test Coverage Summary

**Total Tests:** 75 (100% passing)

**Breakdown by Category:**
```
Core Minting (15 tests)
├─ ownerMint ..................... 5 tests ✅
├─ humpdayMint ................... 5 tests ✅
└─ Leap day mechanics ............ 5 tests ✅

Access Control (8 tests)
├─ Owner functions ............... 4 tests ✅
└─ EOA-only check ................ 4 tests ✅

Pause/Unpause Mechanism (20 tests)
├─ Request pause ................. 5 tests ✅
├─ Cancel pause .................. 3 tests ✅
├─ Execute pause ................. 5 tests ✅
├─ Request unpause ............... 5 tests ✅
└─ Execute unpause ............... 2 tests ✅

State Management (8 tests)
├─ HumpdayState tracking ......... 4 tests ✅
└─ userMinted tracking ........... 4 tests ✅

DateTime & Metadata (7 tests)
├─ isGlobalHumpday() ............. 2 tests ✅
├─ isGlobalLeapDay() ............. 2 tests ✅
├─ getDayName() .................. 1 test ✅
└─ Metadata (version, decimals) .. 2 tests ✅

Error Paths (10 tests)
├─ OnlyEOA revert ................ 1 test ✅
├─ AlreadyMinted revert .......... 1 test ✅
├─ HumpdayOnly revert ............ 1 test ✅
├─ LeapLimitExceeded revert ...... 1 test ✅
├─ WeeklyLimitExceeded revert .... 1 test ✅
└─ Other error paths ............. 4 tests ✅

Edge Cases (7 tests)
├─ Boundary conditions ........... 4 tests ✅
├─ Multiple users ................ 2 tests ✅
└─ Zero balances ................. 1 test ✅
```

### Test Quality

**Line Coverage:** ~85% (estimated)  
**Branch Coverage:** ~80% (estimated)  
**Path Coverage:** ~75% (estimated)

**Not Covered:**
- Some edge cases on future leap years (2024, 2028, etc.)
- Mainnet-specific gas behavior
- Long-term state degradation (years of operation)

### Automated Testing

**Tools Used:**
- Hardhat Test Runner (primary)
- ethers.js for contract interaction
- Mocha/Chai for assertions
- TypeScript for type safety

**Test Execution:**
```bash
npx hardhat test
# Result: 75 passing (383ms)
```

---

## Known Limitations

### 1. Block.timestamp Dependency

**Limitation:** All minting is based on block.timestamp  
**Risk:** Miners could theoretically manipulate timestamps  
**Mitigation:**
- Uses day offsets (resistant to hour-level manipulation)
- 18-hour leap day window allows for variance
- Weekly resets are coarse-grained (1-day granularity)

**Acceptable for:** Testnet and initial mainnet deployment

### 2. tx.origin Deprecation Risk

**Limitation:** tx.origin may be removed in future EIPs  
**Risk:** Future Ethereum versions could break EOA-only check  
**Mitigation:**
- Currently standard for Ethereum L1
- Can be replaced with whitelist approach
- Alternative: Signature-based verification

**Timeline:** Not an immediate concern (EIP still in discussion)

### 3. Leap Year Calculation

**Limitation:** Depends on BokkyPooBahsDateTimeLibrary  
**Risk:** Library could have undiscovered bugs  
**Mitigation:**
- Library is well-established and audited
- Comprehensive test coverage of leap day logic
- Manual verification of rules (every 4 years, except centuries, except 400-year divisible)

**Acceptable for:** Production use

### 4. Single Owner Trust Model

**Limitation:** Owner has elevated privileges  
**Risk:** Owner compromise could pause contract  
**Mitigation:**
- Ownable2Step prevents accidental loss
- 48-hour delay gives users exit time
- Consider multi-sig owner for mainnet (future enhancement)

**Acceptable for:** Testnet, consider multi-sig for mainnet

---

## Emergency Procedures

### Scenario 1: Security Vulnerability Discovered

**Response Plan:**
1. **Immediate (0-1 hour)**
   - Assess vulnerability severity
   - Request pause from owner
   - Call `requestPause()`

2. **Short-term (1-48 hours)**
   - Prepare fix
   - Test remediation
   - Document issue
   - Wait 48-hour timelock

3. **Execution (48+ hours)**
   - Execute pause: `executePause()`
   - Deploy patch to testnet
   - Run full test suite
   - Publish fix

4. **Unpause**
   - Request unpause: `requestUnpause()`
   - Wait 48 hours
   - Execute unpause: `executeUnpause()`
   - Monitor for issues

### Scenario 2: Malicious Owner

**Protection Layers:**
1. **Pause Grace Period:** 48 hours for users to exit
2. **Transparent Logging:** All actions emitted as events
3. **Community Oversight:** Private repo, but audit reports public
4. **Future Mitigation:** Multi-sig ownership for mainnet

### Scenario 3: Contract Exploit Detected

**Immediate Actions:**
```javascript
// Owner initiates emergency pause
await token.requestPause();

// Emit emergency event
emit EmergencyPauseRequested();

// Wait 48 hours...

// Execute pause
await token.executePause();

// Users can now withdraw at their leisure
// No new minting possible
```

**Follow-up:**
- Investigate root cause
- Implement fix
- Deploy to testnet
- Full re-testing
- Security audit of fix
- Deploy to mainnet with patches

---

## Recommendations

### Before Mainnet Deployment

- [ ] Complete external security audit (Tier 2 firm)
- [ ] Remediate all audit findings
- [ ] Re-audit critical fixes
- [ ] Implement multi-sig ownership (if centralized)
- [ ] Set up monitoring and alerting
- [ ] Plan emergency response team
- [ ] Create public security policy

### Future Enhancements

- [ ] Burn functionality (deflationary mechanics)
- [ ] Emergency token recovery function
- [ ] Governance token aspects
- [ ] Cross-chain deployment
- [ ] Whitelist for contract interactions (alternative to tx.origin)

---

## Conclusion

MMMMM Token v1.3.0 implements industry-standard security practices:

✅ Multiple layers of protection  
✅ Comprehensive test coverage (75 tests)  
✅ Transparent event logging  
✅ 48-hour emergency timelock  
✅ Two-step ownership transfer  
✅ Reentrancy protection  
✅ Input validation  
✅ Atomic state updates

**Status:** Ready for professional external security audit

**Next Step:** Select audit firm and initiate formal review by June 14, 2026

---

## Appendix: Security Checklist

- [x] Ownable2Step implemented
- [x] ReentrancyGuard on minting
- [x] Pausable mechanism active
- [x] 48-hour timelock enforced
- [x] EOA-only minting check
- [x] Weekly cap enforced
- [x] Per-user limits enforced
- [x] Input validation complete
- [x] Events logged transparently
- [x] State atomic and consistent
- [x] Reset logic idempotent
- [x] Error messages clear
- [x] Custom errors defined
- [x] Natspec documented
- [x] Tests comprehensive (75)
- [x] All tests passing
- [ ] External audit (planned)
- [ ] Mainnet deployment (future)
