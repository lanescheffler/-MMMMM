# Manual Sepolia Testing Guide

## Deployed Contracts (Sepolia, 2026-10-29)

| Contract | Address |
|---|---|
| **V2** MikeMikeMikeMikeMikesToken (MMMMM) | [`0xD552C119f30280a283E4658ba35aa50a802bD4C4`](https://sepolia.etherscan.io/address/0xD552C119f30280a283E4658ba35aa50a802bD4C4) |
| V2 OwnerVesting (holds the 555.555 owner allocation) | [`0x15655faE6cbB50b224602BceD5c097371F1f1fBf`](https://sepolia.etherscan.io/address/0x15655faE6cbB50b224602BceD5c097371F1f1fBf) |
| **V1** MikeMikeMikeMikeMikesToken Classic (MMMMMC) | [`0x2487C671419A69E85EdA239d11B9c9d00C61CBEF`](https://sepolia.etherscan.io/address/0x2487C671419A69E85EdA239d11B9c9d00C61CBEF) |

The earlier V1 deployment at `0x84cEE319Cb4B90Bb43c2822aaf7Aa1D9C4a4438c` runs the pre-fix bytecode (broken weekly reset and leap detection) and is retired.

## Testing V2

V2 mints need a signed authorization, so the signer service must be running. First window: **Tue 2026-11-03 10:00 UTC** (windows run Tue 10:00 – Thu 12:00 UTC).

1. `cd signer-service && npm start` (reads `signer-service/.env`; `/health` should report `"ok": true`).
2. Request an authorization for your wallet (Turnstile test secret accepts the dummy token on Sepolia):
   ```bash
   curl -s -X POST -H 'Content-Type: application/json' \
     --data '{"account":"0xYourWallet","captchaToken":"XXXX.DUMMY.TOKEN.XXXX"}' \
     http://127.0.0.1:8787/authorize
   ```
3. On Etherscan → V2 → **Write Contract** → `mint(account, deadline, signature)`, paste the three values from the response, and submit from any wallet. The token goes to `account`.
4. A second request for the same wallet in the same week returns `409 not_eligible`.

## Testing V1 (MMMMMC)

## Option 1: Etherscan Web Interface (Easiest)

### View Contract State
1. Go to https://sepolia.etherscan.io/address/0x2487C671419A69E85EdA239d11B9c9d00C61CBEF
2. Click the **"Read Contract"** tab
3. Connect your MetaMask wallet
4. Query functions:
   - `name()` → Returns "MikeMikeMikeMikeMikesToken Classic"
   - `symbol()` → Returns "MMMMMC"
   - `totalSupply()` → Returns total tokens
   - `balanceOf(yourAddress)` → Shows your balance
   - `isGlobalHumpday()` → Checks if today is Wednesday
   - `isGlobalLeapDay()` → Checks if today is Feb 29
   - `userMinted(yourAddress)` → Shows how many times you've minted this week

### Execute Write Functions
1. Click the **"Write Contract"** tab
2. Click "Connect to Web3" and approve in MetaMask
3. Available functions:
   - **`humpdayMint()`** - Mint 1 token (only on Wednesdays)
   - **`burn(amount)`** - Burn your tokens (amount in wei, e.g., `1000000000000000000` for 1 token)
   - **`transfer(to, amount)`** - Send tokens to another address

---

## Option 2: TypeScript Script (Full Control)

Run the info script to see contract state:
```bash
npx hardhat run scripts/test-sepolia.ts --network sepolia
```

This will show:
- Contract info (name, symbol, total supply)
- Your wallet balance
- Whether today is Humpday or Leap Day
- Your weekly mint count

---

## Option 3: Interactive Hardhat Task

Create a custom task for testing. Add this to `hardhat.config.ts`:

```typescript
task("mint", "Mint tokens from Sepolia contract")
  .setAction(async (taskArgs, hre) => {
    const CONTRACT_ADDRESS = "0x2487C671419A69E85EdA239d11B9c9d00C61CBEF";
    const signer = (await hre.ethers.getSigners())[0];
    
    const TOKEN_ABI = [
      "function humpdayMint() public",
      "function balanceOf(address) public view returns (uint256)",
    ];
    
    const contract = new hre.ethers.Contract(CONTRACT_ADDRESS, TOKEN_ABI, signer);
    
    console.log("🚀 Minting...");
    const tx = await contract.humpdayMint();
    console.log(`✅ Mint TX: ${tx.hash}`);
    
    const balance = await contract.balanceOf(signer.address);
    console.log(`💰 New balance: ${hre.ethers.formatUnits(balance, 18)} MMMMM`);
  });
```

Then run:
```bash
npx hardhat mint --network sepolia
```

---

## Option 4: Direct IDE Testing (VS Code)

1. Open a terminal in VS Code
2. Run the test script:
```bash
npm run test
```

This runs all existing tests on your local fork. They should all pass!

---

## What to Test

### 1. **Check Balance**
   - Verify you have 555.555 MMMMM from the initial `ownerMint()`
   - Check on Etherscan: https://sepolia.etherscan.io/token/0x2487C671419A69E85EdA239d11B9c9d00C61CBEF

### 2. **Test Mint (Only if Today is Wednesday)**
   - If today is Wednesday, click "Write" → "humpdayMint()"
   - You should gain 1 MMMMM
   - Next Wednesday you can do it again

### 3. **Test Burn**
   - Click "Write" → "burn()"
   - Enter amount in wei: `1000000000000000000` (= 1 MMMMM)
   - Approve the transaction
   - Your balance should decrease by 1
   - Total supply should also decrease

### 4. **Test Transfer**
   - Click "Write" → "transfer()"
   - Enter recipient address
   - Enter amount in wei: `100000000000000000` (= 0.1 MMMMM)
   - Send to a test address

### 5. **Check Events**
   - Go back to Etherscan
   - Click the **"Logs"** tab on your transaction
   - You should see event emissions (TokensMinted, TokensBurned, Transfer)

---

## Transaction Monitoring

After each action:
1. Check your transaction on Sepolia Etherscan
2. Verify gas costs
3. Check the "Logs" tab for emitted events

Example: https://sepolia.etherscan.io/tx/0x6746164f744a60b73a78bfa7318d2799ebfeacfaddc86abec9270226fe8f710c

---

## Environment Variable Setup

When using TypeScript scripts, the keystore will prompt for your password:
```
[hardhat-keystore] Enter the password: ****
```

This is your encrypted keystore password (NOT your MetaMask password).

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| "Only on Humpday" error | Wait until Wednesday (or test on local fork) |
| "Insufficient balance" | You need ETH for gas - get more from faucet |
| Can't connect MetaMask | Check network is Sepolia in MetaMask |
| Transaction reverted | Check contract logs on Etherscan for reason |

---

## Next Steps

Once you've confirmed everything works:
1. ✅ Test burning tokens
2. ✅ Test transferring tokens
3. ✅ Verify events on Etherscan
4. ✅ Plan mainnet deployment with encrypted keys

Good luck! 🚀
