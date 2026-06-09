# MMMMM Token Frontend Integration Guide

**Version:** 1.4.0  
**Last Updated:** 2026-06-09  
**Status:** Production-Ready

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Installation](#installation)
3. [Contract Setup](#contract-setup)
4. [Core Functions](#core-functions)
5. [React Component Examples](#react-component-examples)
6. [Event Listening](#event-listening)
7. [Error Handling](#error-handling)
8. [Common Patterns](#common-patterns)
9. [Troubleshooting](#troubleshooting)

---

## Quick Start

**5-minute setup:**

```typescript
import { ethers } from "ethers";

// 1. Connect wallet
const provider = new ethers.BrowserProvider(window.ethereum);
const signer = await provider.getSigner();

// 2. Get token contract
const CONTRACT_ADDRESS = "0x..."; // Sepolia address
const ABI = [...]; // See Contract Setup below
const token = new ethers.Contract(CONTRACT_ADDRESS, ABI, signer);

// 3. Call function
const tx = await token.humpdayMint();
const receipt = await tx.wait();

// 4. Check result
const balance = await token.balanceOf(signer.address);
console.log("Your balance:", ethers.formatUnits(balance, 18));
```

---

## Installation

### Prerequisites

- Node.js 18+
- npm or yarn
- MetaMask or similar Web3 wallet

### Setup

```bash
npm install ethers web3modal
# or
yarn add ethers web3modal
```

### Import

```typescript
import { ethers } from "ethers";
```

---

## Contract Setup

### Contract Address (Sepolia Testnet)

```typescript
const MMMMM_ADDRESS = "0x..."; // Will be provided after deployment
```

### ABI Import

Create `abis/MMMMM.json`:

```json
[
  {
    "inputs": [],
    "name": "humpdayMint",
    "outputs": [],
    "type": "function"
  },
  {
    "inputs": [
      { "name": "amount", "type": "uint256" }
    ],
    "name": "burn",
    "outputs": [],
    "type": "function"
  },
  {
    "inputs": [],
    "name": "isGlobalHumpday",
    "outputs": [
      { "name": "", "type": "bool" }
    ],
    "type": "function"
  },
  {
    "anonymous": false,
    "inputs": [
      { "indexed": true, "name": "user", "type": "address" },
      { "indexed": false, "name": "amount", "type": "uint256" },
      { "indexed": false, "name": "isLeapDay", "type": "bool" }
    ],
    "name": "TokensMinted",
    "type": "event"
  }
]
```

### Initialize Contract

```typescript
import MMMMM_ABI from "./abis/MMMMM.json";

export const getTokenContract = (signer) => {
  return new ethers.Contract(
    MMMMM_ADDRESS,
    MMMMM_ABI,
    signer
  );
};
```

---

## Core Functions

### 1. Check if it's Minting Time

```typescript
const token = getTokenContract(signer);

// Check if Wednesday globally
const isHumpday = await token.isGlobalHumpday();
console.log("Can mint now?", isHumpday);

// Check if leap day
const isLeapDay = await token.isGlobalLeapDay();
console.log("Leap day special event?", isLeapDay);

// Get current day name
const dayName = await token.getDayName();
console.log("Today is:", dayName);
```

### 2. Mint Tokens

```typescript
// Regular minting (Wednesday)
try {
  const tx = await token.humpdayMint();
  console.log("Transaction sent:", tx.hash);
  
  const receipt = await tx.wait();
  console.log("Minted! Block:", receipt.blockNumber);
} catch (error) {
  if (error.reason === "HumpdayOnly") {
    console.error("Can only mint on Wednesday");
  } else if (error.reason === "AlreadyMinted") {
    console.error("You already minted this week");
  }
}
```

### 3. Check User Balance

```typescript
const balance = await token.balanceOf(userAddress);
const formatted = ethers.formatUnits(balance, 18);
console.log("Balance:", formatted, "MMMMM");
```

### 4. Burn Tokens

```typescript
const amountToBurn = ethers.parseUnits("5", 18); // 5 tokens

try {
  const tx = await token.burn(amountToBurn);
  const receipt = await tx.wait();
  console.log("Burned 5 tokens!");
} catch (error) {
  console.error("Burn failed:", error.message);
}
```

### 5. Check Pause Status

```typescript
const paused = await token.paused();
console.log("Token is paused:", paused);
```

---

## React Component Examples

### Example 1: Mint Button Component

```typescript
import React, { useState, useEffect } from "react";
import { ethers } from "ethers";

export const MintButton = ({ signer }) => {
  const [isHumpday, setIsHumpday] = useState(false);
  const [isMinting, setIsMinting] = useState(false);
  const [status, setStatus] = useState("");

  const token = new ethers.Contract(
    MMMMM_ADDRESS,
    MMMMM_ABI,
    signer
  );

  // Check if today is Wednesday
  useEffect(() => {
    const checkDay = async () => {
      const humpday = await token.isGlobalHumpday();
      setIsHumpday(humpday);
    };

    checkDay();
    
    // Recheck every minute
    const interval = setInterval(checkDay, 60000);
    return () => clearInterval(interval);
  }, [signer]);

  const handleMint = async () => {
    setIsMinting(true);
    setStatus("Minting...");

    try {
      const tx = await token.humpdayMint();
      setStatus("Waiting for confirmation...");
      
      await tx.wait();
      setStatus("✅ Successfully minted 1 MMMMM!");
      
      // Reset after 3 seconds
      setTimeout(() => setStatus(""), 3000);
    } catch (error) {
      setStatus(`❌ ${error.reason || error.message}`);
    } finally {
      setIsMinting(false);
    }
  };

  return (
    <div style={{ padding: "20px" }}>
      <button
        onClick={handleMint}
        disabled={!isHumpday || isMinting}
        style={{
          padding: "10px 20px",
          fontSize: "16px",
          backgroundColor: isHumpday ? "#4CAF50" : "#CCC",
          color: "white",
          border: "none",
          borderRadius: "5px",
          cursor: isHumpday && !isMinting ? "pointer" : "not-allowed",
        }}
      >
        {isMinting ? "Minting..." : isHumpday ? "Mint MMMMM" : "Not Humpday"}
      </button>
      {status && <p style={{ marginTop: "10px" }}>{status}</p>}
    </div>
  );
};
```

### Example 2: Token Stats Dashboard

```typescript
import React, { useState, useEffect } from "react";
import { ethers } from "ethers";

export const TokenStats = ({ signer, userAddress }) => {
  const [stats, setStats] = useState({
    balance: "0",
    totalSupply: "0",
    dayName: "Loading...",
    isPaused: false,
  });

  const token = new ethers.Contract(
    MMMMM_ADDRESS,
    MMMMM_ABI,
    signer
  );

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const [balance, supply, day, paused] = await Promise.all([
          token.balanceOf(userAddress),
          token.totalSupply(),
          token.getDayName(),
          token.paused(),
        ]);

        setStats({
          balance: ethers.formatUnits(balance, 18),
          totalSupply: ethers.formatUnits(supply, 18),
          dayName: day,
          isPaused: paused,
        });
      } catch (error) {
        console.error("Failed to fetch stats:", error);
      }
    };

    fetchStats();
    const interval = setInterval(fetchStats, 30000); // Update every 30s
    return () => clearInterval(interval);
  }, [signer, userAddress]);

  return (
    <div style={{ padding: "20px", border: "1px solid #CCC", borderRadius: "5px" }}>
      <h3>MMMMM Token Stats</h3>
      <p><strong>Your Balance:</strong> {stats.balance} MMMMM</p>
      <p><strong>Total Supply:</strong> {stats.totalSupply} MMMMM</p>
      <p><strong>Today:</strong> {stats.dayName}</p>
      <p><strong>Status:</strong> {stats.isPaused ? "⏸️ Paused" : "✅ Active"}</p>
    </div>
  );
};
```

### Example 3: Burn Token Component

```typescript
import React, { useState } from "react";
import { ethers } from "ethers";

export const BurnTokens = ({ signer, onSuccess }) => {
  const [amount, setAmount] = useState("0");
  const [isBurning, setIsBurning] = useState(false);

  const token = new ethers.Contract(
    MMMMM_ADDRESS,
    MMMMM_ABI,
    signer
  );

  const handleBurn = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      alert("Please enter a valid amount");
      return;
    }

    setIsBurning(true);

    try {
      const burnAmount = ethers.parseUnits(amount, 18);
      const tx = await token.burn(burnAmount);
      
      await tx.wait();
      
      alert(`✅ Successfully burned ${amount} MMMMM tokens!`);
      setAmount("0");
      
      if (onSuccess) onSuccess();
    } catch (error) {
      alert(`❌ Burn failed: ${error.message}`);
    } finally {
      setIsBurning(false);
    }
  };

  return (
    <div style={{ padding: "20px", border: "1px solid #F44336", borderRadius: "5px" }}>
      <h3>🔥 Burn Tokens (Deflationary)</h3>
      <input
        type="number"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="Amount to burn"
        disabled={isBurning}
        step="0.001"
        min="0"
      />
      <button
        onClick={handleBurn}
        disabled={isBurning}
        style={{
          marginLeft: "10px",
          padding: "10px 20px",
          backgroundColor: "#F44336",
          color: "white",
          border: "none",
          borderRadius: "5px",
          cursor: isBurning ? "not-allowed" : "pointer",
        }}
      >
        {isBurning ? "Burning..." : "Burn"}
      </button>
    </div>
  );
};
```

---

## Event Listening

### Listen for Mint Events

```typescript
// Listen for TokensMinted events
token.on("TokensMinted", (user, amount, isLeapDay, event) => {
  console.log(`${user} minted ${ethers.formatUnits(amount, 18)} tokens`);
  console.log("Leap day event?", isLeapDay);
});

// Stop listening
token.removeAllListeners("TokensMinted");
```

### Listen for Burn Events

```typescript
// Listen for TokensBurned events
token.on("TokensBurned", (user, amount, event) => {
  console.log(`${user} burned ${ethers.formatUnits(amount, 18)} tokens`);
});
```

### Listen for Pause Events

```typescript
// Listen for pause/unpause
token.on("PauseScheduled", (scheduledTime, event) => {
  console.log("Pause scheduled for:", new Date(Number(scheduledTime) * 1000));
});

token.on("PauseExecuted", (executionTime, event) => {
  console.log("Token paused at:", new Date(Number(executionTime) * 1000));
});

token.on("UnpauseExecuted", (executionTime, event) => {
  console.log("Token unpaused at:", new Date(Number(executionTime) * 1000));
});
```

### Query Historical Events

```typescript
// Get all mint events from the last 24 hours
const blockNumber = await provider.getBlockNumber();
const blocksPerDay = 7200; // ~12 seconds per block

const mintEvents = await token.queryFilter(
  token.filters.TokensMinted(),
  blockNumber - blocksPerDay,
  blockNumber
);

mintEvents.forEach((event) => {
  console.log("Minter:", event.args.user);
  console.log("Amount:", ethers.formatUnits(event.args.amount, 18));
  console.log("Leap day:", event.args.isLeapDay);
});
```

---

## Error Handling

### Common Errors & Solutions

```typescript
const handleMintError = (error) => {
  if (error.reason === "HumpdayOnly") {
    return "Can only mint on Wednesdays (or during leap day event)";
  }
  
  if (error.reason === "AlreadyMinted") {
    return "You've already minted this week. Try again next Wednesday!";
  }
  
  if (error.reason === "LeapLimitExceeded") {
    return "You've reached the 5-token limit for leap day";
  }
  
  if (error.reason === "WeeklyLimitExceeded") {
    return "Weekly minting cap reached. Try again next week!";
  }
  
  if (error.reason === "OnlyEOA") {
    return "Smart contracts cannot mint. Use a wallet instead.";
  }
  
  if (error.code === "INSUFFICIENT_FUNDS") {
    return "Not enough ETH for gas fees";
  }
  
  if (error.code === "ACTION_REJECTED") {
    return "Transaction rejected by user";
  }
  
  return error.message || "Unknown error occurred";
};

try {
  await token.humpdayMint();
} catch (error) {
  const message = handleMintError(error);
  console.error(message);
}
```

---

## Common Patterns

### Pattern 1: Auto-Retry with Backoff

```typescript
const mintWithRetry = async (maxRetries = 3) => {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const tx = await token.humpdayMint();
      return await tx.wait();
    } catch (error) {
      if (i < maxRetries - 1) {
        // Wait before retrying (exponential backoff)
        await new Promise((resolve) =>
          setTimeout(resolve, Math.pow(2, i) * 1000)
        );
      } else {
        throw error;
      }
    }
  }
};

// Usage
try {
  await mintWithRetry();
  console.log("Successfully minted after retries");
} catch (error) {
  console.error("Failed after max retries:", error);
}
```

### Pattern 2: Gas Price Optimization

```typescript
const estimateGasAndMint = async () => {
  try {
    // Estimate gas
    const gasEstimate = await token.humddayMint.estimateGas();
    console.log("Estimated gas:", gasEstimate.toString());

    // Get current gas price
    const gasPrice = await provider.getFeeData();
    console.log("Gas price:", ethers.formatUnits(gasPrice.gasPrice, "gwei"), "gwei");

    // Send with custom gas settings
    const tx = await token.humpdayMint({
      gasLimit: gasEstimate.mul(110).div(100), // 10% buffer
      maxPriorityFeePerGas: gasPrice.maxPriorityFeePerGas,
      maxFeePerGas: gasPrice.maxFeePerGas,
    });

    return await tx.wait();
  } catch (error) {
    console.error("Mint with gas optimization failed:", error);
  }
};
```

### Pattern 3: Batch Operations

```typescript
const batchOperations = async (operations) => {
  const results = [];
  
  for (const op of operations) {
    try {
      let result;
      
      if (op.type === "mint") {
        result = await token.humpdayMint();
      } else if (op.type === "burn") {
        result = await token.burn(ethers.parseUnits(op.amount, 18));
      } else if (op.type === "transfer") {
        result = await token.transfer(op.to, ethers.parseUnits(op.amount, 18));
      }
      
      results.push({ operation: op, tx: result.hash, status: "pending" });
      
      // Wait a bit between operations
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (error) {
      results.push({ operation: op, error: error.message, status: "failed" });
    }
  }
  
  return results;
};

// Usage
const ops = [
  { type: "mint" },
  { type: "burn", amount: "1" },
  { type: "transfer", to: "0x...", amount: "5" },
];

const results = await batchOperations(ops);
```

### Pattern 4: Real-time Balance Updates

```typescript
export const useTokenBalance = (signer, userAddress) => {
  const [balance, setBalance] = useState("0");

  useEffect(() => {
    const token = new ethers.Contract(
      MMMMM_ADDRESS,
      MMMMM_ABI,
      signer
    );

    // Initial fetch
    const updateBalance = async () => {
      const bal = await token.balanceOf(userAddress);
      setBalance(ethers.formatUnits(bal, 18));
    };

    updateBalance();

    // Listen for Transfer events
    const filter = token.filters.Transfer(userAddress);
    token.on(filter, updateBalance);

    // Cleanup
    return () => token.removeAllListeners(filter);
  }, [signer, userAddress]);

  return balance;
};

// Usage in React
const UserBalance = ({ signer, userAddress }) => {
  const balance = useTokenBalance(signer, userAddress);
  return <p>Balance: {balance} MMMMM</p>;
};
```

---

## Troubleshooting

### Issue: "MetaMask is not defined"

**Solution:**
```typescript
if (typeof window !== "undefined" && window.ethereum) {
  const provider = new ethers.BrowserProvider(window.ethereum);
} else {
  console.error("MetaMask not installed");
}
```

### Issue: Wrong Network

**Solution:**
```typescript
const SEPOLIA_CHAIN_ID = 11155111;

const checkNetwork = async () => {
  const network = await provider.getNetwork();
  
  if (network.chainId !== SEPOLIA_CHAIN_ID) {
    // Request network switch
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xaa36a7" }], // Sepolia hex
    });
  }
};
```

### Issue: "Cannot read property 'wait' of null"

**Solution:**
```typescript
// Always check if transaction was sent
const tx = await token.humpdayMint();
if (tx) {
  const receipt = await tx.wait();
} else {
  console.error("Transaction not sent");
}
```

### Issue: Insufficient Gas

**Solution:**
```typescript
// Add buffer to gas estimate
const gasEstimate = await token.humpdayMint.estimateGas();
const tx = await token.humpdayMint({
  gasLimit: gasEstimate.mul(115).div(100), // 15% buffer
});
```

---

## Support Resources

- **Sepolia Faucet:** https://sepolia-faucet.pk910.de/
- **Etherscan Sepolia:** https://sepolia.etherscan.io/
- **ethers.js Docs:** https://docs.ethers.org/
- **MMMMM Documentation:** See `ARCHITECTURE.md`, `TOKEN_MECHANICS.md`

---

## Next Steps

1. Deploy your frontend to Vercel/Netlify
2. Test all functions on Sepolia testnet
3. Monitor gas costs and optimize
4. Add analytics/tracking
5. Deploy to mainnet when ready

Happy integrating! 🚀
