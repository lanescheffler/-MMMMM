# Manual Sepolia Testing Guide

## Deployed Contracts (Sepolia, 2026-12-21)

| Contract | Address |
|---|---|
| **V2** MikeMikeMikeMikeMikesToken (MMMMM) 2.1.0 | [`0x2AddeFd50c3E54bAE903f5ac37B45e01Cdb9C9a8`](https://sepolia.etherscan.io/address/0x2AddeFd50c3E54bAE903f5ac37B45e01Cdb9C9a8) |
| V2 OwnerVesting (holds the 555.555 owner allocation) | [`0x5A3a300E12E3215F2C81Fd533F78827e1e5Fd847`](https://sepolia.etherscan.io/address/0x5A3a300E12E3215F2C81Fd533F78827e1e5Fd847) |
| Owner and vesting beneficiary: Safe 1.5.0, 2-of-3 | [`0xCf531F73b60CCc53B1337e24D08a128754D20d80`](https://app.safe.global/home?safe=sep:0xCf531F73b60CCc53B1337e24D08a128754D20d80) |
| **V1** MikeMikeMikeMikeMikesToken Classic (MMMMMC) | [`0x2487C671419A69E85EdA239d11B9c9d00C61CBEF`](https://sepolia.etherscan.io/address/0x2487C671419A69E85EdA239d11B9c9d00C61CBEF) |

### Deployment history

Every contract the deployer wallet `0xD205b63225587cF91B6c5E8eddA38dB922Ba670C` has created on Sepolia, reconstructed from on-chain data. Times are UTC. All owned by the deployer, except the 2.1.0 rehearsal, which is owned by the Safe.

| Created | Contract | Version | Status | Activity |
|---|---|---|---|---|
| 2025-04-16 04:53 | [`0x5AC1E7b1FACB68E87e4080996613d53f7Eb90476`](https://sepolia.etherscan.io/address/0x5AC1E7b1FACB68E87e4080996613d53f7Eb90476) MMMMM | 1.1.0 | retired, unverified | none (supply 0) |
| 2025-04-16 05:59 | [`0xB7b7299ad4f246738439d3fAb27154A083F73d9D`](https://sepolia.etherscan.io/address/0xB7b7299ad4f246738439d3fAb27154A083F73d9D) MMMMM | 1.1.0 | retired, unverified | none (supply 0) |
| 2025-04-30 03:55 | [`0x1DD058D9D0EE86b3D577c411DBFaaE41328D5F52`](https://sepolia.etherscan.io/address/0x1DD058D9D0EE86b3D577c411DBFaaE41328D5F52) MMMMM | 1.2.0 | retired, unverified | 1-token Wednesday mint ([tx](https://sepolia.etherscan.io/tx/0x46b3750db5c0155954ebd20178b9b356eb6a02204456798d9b001b59b8ebf643)), owner mint ([tx](https://sepolia.etherscan.io/tx/0xad6b042d8ae410e2cb984ddff9dd2aefad5af48c1f31623d09e758bff7f47291)); supply 556.555 |
| 2026-06-24 03:43 | [`0x84cEE319Cb4B90Bb43c2822aaf7Aa1D9C4a4438c`](https://sepolia.etherscan.io/address/0x84cEE319Cb4B90Bb43c2822aaf7Aa1D9C4a4438c) MMMMM | 1.4.0 | retired, unverified | owner mint ([tx](https://sepolia.etherscan.io/tx/0x4200437cdcb67af973a02395889fce04ba004375dfde874cb32f256e8cfc6048)); supply 555.555 |
| 2026-10-29 02:54 | [`0xD552C119f30280a283E4658ba35aa50a802bD4C4`](https://sepolia.etherscan.io/address/0xD552C119f30280a283E4658ba35aa50a802bD4C4) **V2 MMMMM** + vesting [`0x15655…1fBf`](https://sepolia.etherscan.io/address/0x15655faE6cbB50b224602BceD5c097371F1f1fBf) | 2.0.0 | retired, verified | owner allocation minted into vesting at deploy; supply 555.555 |
| 2026-10-29 03:02 | [`0x2487C671419A69E85EdA239d11B9c9d00C61CBEF`](https://sepolia.etherscan.io/address/0x2487C671419A69E85EdA239d11B9c9d00C61CBEF) **V1 Classic MMMMMC** | 1.6.1 | **current**, verified | owner mint ([tx](https://sepolia.etherscan.io/tx/0x78bf915fb6d605a252f5743b0e69d592014920885287e799a997eb4a13fc5bdd)), test `humpdayMint` 2026-10-29 03:39 ([tx](https://sepolia.etherscan.io/tx/0x262cb2d563b17800cf458f67bc8e224429d008666a5d82ddb84ec0e1e450572c)); supply 556.555 |
| 2026-12-21 06:29 | [`0x2AddeFd50c3E54bAE903f5ac37B45e01Cdb9C9a8`](https://sepolia.etherscan.io/address/0x2AddeFd50c3E54bAE903f5ac37B45e01Cdb9C9a8) **V2 MMMMM** + vesting [`0x5A3a…d847`](https://sepolia.etherscan.io/address/0x5A3a300E12E3215F2C81Fd533F78827e1e5Fd847) | 2.1.0 | **current**, verified | mainnet rehearsal: owner and beneficiary are the 2-of-3 Safe `0xCf53…0d80`; first window 2026-12-22 10:00 UTC; supply 555.555 |

Notes:
- Safe rehearsal, 2026-12-22 (UTC): `pause()` (Safe nonce 0) and `unpause()` (nonce 1) each proposed and signed by owner 1, confirmed by owner 2 (sign only, no gas), and executed by owner 1 through the Transaction Builder. On-chain `paused()` read true, then false. Only the executing signer needs ETH.
- First 2.1.0 mint, 2026-12-23 (week 0): owner 3 `0x2761…42A0` minted 1 MMMMM through the website (MetaMask, Turnstile test key, local signer service). Afterwards `weekMinted(0)` = 1, `totalSupply` = 556.555, `canMint(owner 3)` = false, and the site refused a second mint.
- The 2.1.0 deploy used 23.7M gas on Sepolia but estimates at 3.45M on mainnet (same transaction, `eth_estimateGas`, 2026-12-21), matching a local deploy. Sepolia prices contract creation higher; don't budget mainnet from Sepolia gas.
- The four retired contracts predate the audit fixes (weekly reset, weekly cap reset, leap detection, `tx.origin` gate). They are harmless test deployments; hide them in wallets.
- The 2025 contracts and the June 2026 contract were deployed before the Hardhat keystore existed (it was created 2026-06-24 04:29 UTC), most likely from Remix with MetaMask.
- The 1.2.0 contract's 1-token mint used a function from that unverified version (selector `0xa5f16f06`); 2025-04-30 was a Wednesday.

### Verified so far

| Date (UTC) | Contract | Check | Result |
|---|---|---|---|
| 2026-10-29 | V2 | Deploy + 5 post-deploy checks; owner, signer, vesting, supply re-read on-chain | pass |
| 2026-10-29 | V2 | Signer service against live contract: `/health` ok, authorization correctly refused outside the window (`window_closed`) | pass |
| 2026-10-29 | V1 Classic | Owner mint (555.555) | pass |
| 2026-10-29 | V1 Classic | `humpdayMint` during the window → 1 MMMMMC | pass |
| 2026-11-03 | V2 | First weekly window: authorize → mint → repeat refused | pending |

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
