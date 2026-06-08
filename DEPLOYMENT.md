# 🚀 Sepolia Deployment Guide for MMMMM Token

## Prerequisites

Before deploying, ensure you have:
- **Test ETH** on Sepolia testnet (for gas fees) - Get from faucet
- **Alchemy API Key** - For RPC access
- **MetaMask Private Key** - For signing transactions
- **Etherscan API Key** (optional) - For automatic verification

---

## Step 1: Get Test ETH 💰

Your account needs ETH to pay for gas fees. Get test ETH from:

### Option A: Alchemy Faucet (Recommended)
1. Go to: https://www.alchemy.com/faucets/ethereum
2. Sign up with your email
3. Paste your wallet address (get from MetaMask)
4. Claim test ETH

### Option B: Other Faucets
- https://sepoliafaucet.com
- https://www.infura.io/faucet/sepolia

---

## Step 2: Get Alchemy RPC URL 🔗

1. Go to: https://alchemy.com
2. Sign up (or log in)
3. Click "Create App"
4. Select:
   - Chain: **Ethereum**
   - Network: **Sepolia**
   - Name: "MMMMM Token" (or any name)
5. Click "Create app"
6. Click "API Key" button
7. Copy the HTTPS URL (looks like: `https://eth-sepolia.g.alchemy.com/v2/...`)

---

## Step 3: Get Private Key from MetaMask 🔑

⚠️ **IMPORTANT:** Never share your private key!

1. Open MetaMask
2. Click the menu (hamburger icon, top right)
3. Click "Settings"
4. Click "Security & Privacy"
5. Click "Show Private Key"
6. Enter your MetaMask password
7. Copy the private key (64 characters, starting with 0x or not)

---

## Step 4: Create .env.local 📝

1. Copy `.env.local.example` to `.env.local`
   ```bash
   cp .env.local.example .env.local
   ```

2. Open `.env.local` and fill in:
   ```
   SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_API_KEY
   SEPOLIA_PRIVATE_KEY=YOUR_64_CHARACTER_HEX_KEY
   ETHERSCAN_API_KEY=YOUR_API_KEY_HERE  # Optional
   ```

3. Save the file (it's in .gitignore, so it won't be committed)

---

## Step 5: Install Dependencies 📦

```bash
npm install
```

This installs all required packages including hardhat-verify for Etherscan integration.

---

## Step 6: Compile Contract ✅

```bash
npx hardhat compile
```

Expected output:
```
Compiling 14 files with 0.8.30
Compilation finished successfully
```

---

## Step 7: Deploy to Sepolia 🚀

```bash
npx hardhat run scripts/deploy-sepolia.ts --network sepolia
```

The script will:
1. Check your account balance
2. Deploy the MikeMikeMikeMikeMikesToken contract
3. Execute `ownerMint()` to initialize 555.555 tokens
4. Wait 30 seconds
5. Verify the contract on Etherscan (if API key provided)
6. Display the contract address and Etherscan link

**Expected output:**
```
🚀 Deploying MMMMM Token to Sepolia Testnet...

📝 Deploying with account: 0x...
💰 Account balance: X.X ETH

⏳ Deploying MikeMikeMikeMikeMikesToken...
✅ Contract deployed successfully!

📍 Contract Address: 0x...
📍 Etherscan Link: https://sepolia.etherscan.io/address/0x...
```

---

## Step 8: Verify on Etherscan ✓

1. Go to the Etherscan link from deployment output
2. Verify the contract is there
3. Check "Read Contract" works
4. Check your MMMMM balance

---

## Step 9: Test the Token (Optional) 🧪

Once deployed, you can test:

### Check if Today is Humpday (Wednesday)
Go to Etherscan → Contract tab → Read Contract → Call `isGlobalHumpday()`
- If true: Try minting with `humpdayMint()`
- If false: Wait until Wednesday

### Check Your Balance
Read Contract → Call `balanceOf()` with your address

### Check Token Info
Read Contract:
- `name()` → "MikeMikeMikeMikeMikes Token"
- `symbol()` → "MMMMM"
- `totalSupply()` → Should show minted amount
- `version()` → "1.3.0"

---

## Troubleshooting 🔧

### "Error: insufficient funds for gas"
- Your account needs test ETH
- Get more from faucet (see Step 1)
- Check balance: `npx hardhat run --network sepolia -c "console.log(await ethers.provider.getBalance('YOUR_ADDRESS'))"`

### "Error: SEPOLIA_RPC_URL not configured"
- Create `.env.local` file
- Add your Alchemy URL from Step 2
- File must be in project root

### "Error: SEPOLIA_PRIVATE_KEY invalid"
- Private key should be 64 hex characters
- Can include `0x` prefix or not
- Don't include quotes in .env.local

### "Error: Request limit exceeded"
- Your Alchemy free tier has rate limits
- Wait a few moments and try again
- Or upgrade Alchemy plan

### "Contract deployment timed out"
- Network might be congested
- Try again in a few minutes
- You can reuse the same private key for multiple deployments

### "Contract already verified"
- This is normal if deploying to same address
- You can safely ignore this message

---

## Next Steps After Deployment 📋

1. **Test on Sepolia** - Call functions via Etherscan
2. **Monitor Gas Costs** - You now know what gas fees to expect
3. **Plan Mainnet Deployment** - Once tested, consider mainnet deployment
4. **Implement Additional Security** - See HIGH priority issues:
   - Add timelock for pause/unpause functions
   - Implement two-step ownership transfer
   - Add leap day supply cap

---

## Security Checklist ✅

Before mainnet deployment:
- [ ] Deployment script works on Sepolia
- [ ] All contract functions tested
- [ ] Contract verified on block explorer
- [ ] No funds lost during testing
- [ ] Security audit completed (v1.3.0 passed 4/12 fixes)
- [ ] Additional security fixes implemented (HIGH priority items)
- [ ] Contract code audited by third-party (optional but recommended)

---

## Useful Links 🔗

- Sepolia Faucet: https://sepoliafaucet.com
- Alchemy Dashboard: https://dashboard.alchemy.com
- Sepolia Etherscan: https://sepolia.etherscan.io
- Hardhat Docs: https://hardhat.org/hardhat-runner/docs/getting-started
- OpenZeppelin Docs: https://docs.openzeppelin.com/contracts/5.x/

---

Good luck with your deployment! 🎉
