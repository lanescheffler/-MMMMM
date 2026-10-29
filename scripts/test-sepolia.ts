import { ethers } from "ethers";

// Your deployed contract address
const CONTRACT_ADDRESS = "0x2487C671419A69E85EdA239d11B9c9d00C61CBEF"; // V1 (MMMMMC)

// MMMMM Token ABI (essential functions)
const TOKEN_ABI = [
  "function name() public view returns (string)",
  "function symbol() public view returns (string)",
  "function decimals() public view returns (uint8)",
  "function totalSupply() public view returns (uint256)",
  "function balanceOf(address account) public view returns (uint256)",
  "function approve(address spender, uint256 amount) public returns (bool)",
  "function transfer(address to, uint256 amount) public returns (bool)",
  "function burn(uint256 amount) public",
  "function humpdayMint() public",
  "function isGlobalHumpday() public view returns (bool)",
  "function isGlobalLeapDay() public view returns (bool)",
  "function userMinted(address user) public view returns (uint256)",
  "function owner() public view returns (address)",
  "function paused() public view returns (bool)",
];

async function main() {
  console.log("🧪 MMMMM Token - Sepolia Manual Testing\n");

  // Connect to Sepolia
  const rpc = process.env.SEPOLIA_RPC_URL || "https://eth-sepolia.g.alchemy.com/v2/YOUR_API_KEY";
  const provider = new ethers.JsonRpcProvider(rpc);

  // Create contract instance (read-only for now)
  const contract = new ethers.Contract(CONTRACT_ADDRESS, TOKEN_ABI, provider);

  console.log("📊 CONTRACT INFO:");
  console.log("================");
  const name = await contract.name();
  const symbol = await contract.symbol();
  const decimals = await contract.decimals();
  const totalSupply = await contract.totalSupply();
  const owner = await contract.owner();
  const paused = await contract.paused();

  console.log(`Name: ${name}`);
  console.log(`Symbol: ${symbol}`);
  console.log(`Decimals: ${decimals}`);
  console.log(`Total Supply: ${ethers.formatUnits(totalSupply, decimals)} ${symbol}`);
  console.log(`Owner: ${owner}`);
  console.log(`Paused: ${paused}`);

  console.log("\n📅 SPECIAL DATES:");
  console.log("=================");
  const isHumpday = await contract.isGlobalHumpday();
  const isLeapday = await contract.isGlobalLeapDay();
  console.log(`Is Global Humpday (Wednesday): ${isHumpday}`);
  console.log(`Is Global Leap Day (Feb 29): ${isLeapday}`);

  console.log("\n💰 YOUR WALLET:");
  console.log("===============");
  if (process.env.SEPOLIA_PRIVATE_KEY) {
    const wallet = new ethers.Wallet(process.env.SEPOLIA_PRIVATE_KEY, provider);
    const balance = await contract.balanceOf(wallet.address);
    const userMinted = await contract.userMinted(wallet.address);
    const ethBalance = await provider.getBalance(wallet.address);

    console.log(`Address: ${wallet.address}`);
    console.log(`MMMMM Balance: ${ethers.formatUnits(balance, decimals)} ${symbol}`);
    console.log(`ETH Balance: ${ethers.formatUnits(ethBalance, 18)} ETH`);
    console.log(`Weekly Humpday Mints: ${userMinted}`);

    console.log("\n🚀 TO INTERACT WITH THE CONTRACT:");
    console.log("==================================");
    console.log("1. MINT (if today is Wednesday):");
    console.log("   await contract.connect(wallet).humpdayMint()");
    console.log("");
    console.log("2. BURN TOKENS:");
    console.log("   await contract.connect(wallet).burn(ethers.parseUnits('1', 18))");
    console.log("");
    console.log("3. TRANSFER TOKENS:");
    console.log("   await contract.connect(wallet).transfer('0xRecipientAddress', ethers.parseUnits('10', 18))");
    console.log("");
    console.log("4. CHECK BALANCE:");
    console.log("   await contract.balanceOf(wallet.address)");
  } else {
    console.log("⚠️  SEPOLIA_PRIVATE_KEY not set. Set it to test write functions.");
  }

  console.log("\n📱 VIEW ON ETHERSCAN:");
  console.log("====================");
  console.log(`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`);
  console.log(`Your Wallet: https://sepolia.etherscan.io/address/${process.env.SEPOLIA_PRIVATE_KEY ? new ethers.Wallet(process.env.SEPOLIA_PRIVATE_KEY).address : "YOUR_ADDRESS"}`);
}

main().catch(console.error);
