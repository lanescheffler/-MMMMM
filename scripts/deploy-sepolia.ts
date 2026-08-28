import hre from "hardhat";
import "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import * as readline from "node:readline/promises";

interface DeploymentResult {
  address: string;
  deploymentHash: string;
  blockNumber: number;
}

interface ContractInfo {
  name: string;
  symbol: string;
  version: string;
  totalSupply: string;
  ownerBalance: string;
}

class SepoliaDeployer {
  private ethers: any;

  constructor(ethersInstance: any) {
    this.ethers = ethersInstance;
  }

  async checkBalance(): Promise<void> {
    const [deployer] = await this.ethers.getSigners();
    const balance = await this.ethers.provider.getBalance(deployer.address);
    const balanceEth = this.ethers.formatEther(balance);

    console.log("📝 Deploying with account:", deployer.address);
    console.log("💰 Account balance:", balanceEth, "ETH\n");

    if (balance === 0n) {
      throw new Error(
        "Insufficient funds. Get test ETH from https://www.alchemy.com/faucets/ethereum"
      );
    }
  }

  async deployContract(): Promise<DeploymentResult> {
    console.log("⏳ Deploying MikeMikeMikeMikeMikesToken...");

    const Token = await this.ethers.getContractFactory(
      "MikeMikeMikeMikeMikesToken"
    );
    const token = await Token.deploy();

    const deploymentTx = await token.deploymentTransaction();
    if (!deploymentTx) {
      throw new Error("Deployment transaction not found");
    }

    console.log("⏳ Waiting for confirmation...");
    const receipt = await deploymentTx.wait(1);

    if (!receipt) {
      throw new Error("Deployment receipt not found");
    }

    const address = await token.getAddress();

    console.log("✅ Contract deployed successfully!\n");
    console.log("📍 Contract Address:", address);
    console.log("📍 Transaction Hash:", receipt.hash);
    console.log("📍 Block Number:", receipt.blockNumber);
    console.log(
      "📍 Etherscan Link: https://sepolia.etherscan.io/address/" + address + "\n"
    );

    return {
      address,
      deploymentHash: receipt.hash,
      blockNumber: receipt.blockNumber,
    };
  }

  async initializeContract(contractAddress: string): Promise<void> {
    console.log("💎 Calling ownerMint()...");

    const Token = await this.ethers.getContractFactory(
      "MikeMikeMikeMikeMikesToken"
    );
    const token = Token.attach(contractAddress);

    const mintTx = await token.ownerMint();
    const mintReceipt = await mintTx.wait(1);

    console.log("✅ Owner minted 555.555 MMMMM tokens");
    console.log("📍 Mint TX Hash:", mintReceipt?.hash + "\n");
  }

  async getContractInfo(contractAddress: string): Promise<ContractInfo> {
    const [deployer] = await this.ethers.getSigners();
    const Token = await this.ethers.getContractFactory(
      "MikeMikeMikeMikeMikesToken"
    );
    const token = Token.attach(contractAddress);

    const name = await token.name();
    const symbol = await token.symbol();
    const totalSupply = await token.totalSupply();
    const version = await token.version();
    const ownerBalance = await token.balanceOf(deployer.address);

    return {
      name,
      symbol,
      version,
      totalSupply: this.ethers.formatEther(totalSupply),
      ownerBalance: this.ethers.formatEther(ownerBalance),
    };
  }

  printSummary(
    deployment: DeploymentResult,
    info: ContractInfo,
    deployer: string
  ): void {
    console.log("🎉 Deployment Summary:");
    console.log("-------------------------------------------");
    console.log("Contract Name:", info.name);
    console.log("Symbol:", info.symbol);
    console.log("Contract Address:", deployment.address);
    console.log("Version:", info.version);
    console.log("Total Supply:", info.totalSupply, "MMMMM");
    console.log("Owner Balance:", info.ownerBalance, "MMMMM");
    console.log("Owner:", deployer);
    console.log("-------------------------------------------\n");
  }

  async verifyContract(contractAddress: string): Promise<void> {
    const etherscanKey = process.env.ETHERSCAN_API_KEY;

    if (!etherscanKey || etherscanKey === "YOUR_ETHERSCAN_API_KEY") {
      console.log("ℹ️  Etherscan verification skipped (no API key)");
      console.log("You can verify manually at:");
      console.log("https://sepolia.etherscan.io/address/" + contractAddress + "\n");
      return;
    }

    try {
      console.log("🔍 Verifying contract on Etherscan...");
      console.log("⏳ Waiting 30 seconds before verification...\n");
      await new Promise((resolve) => setTimeout(resolve, 30000));

      await (hre as any).run("verify:verify", {
        address: contractAddress,
        constructorArguments: [],
      });

      console.log("✅ Contract verified on Etherscan!\n");
    } catch (error: any) {
      if (error.message.includes("Already Verified")) {
        console.log("✅ Contract already verified on Etherscan\n");
      } else {
        console.log("⚠️  Verification skipped:", error.message);
        console.log("You can verify manually at:");
        console.log("https://sepolia.etherscan.io/address/" + contractAddress + "\n");
      }
    }
  }

  printNextSteps(contractAddress: string): void {
    console.log("🚀 Deployment complete! Next steps:");
    console.log(
      "1. Go to https://sepolia.etherscan.io/address/" + contractAddress
    );
    console.log("2. Verify the contract is deployed");
    console.log("3. Check your token balance");
    console.log("4. Test minting on Wednesdays (if it's a Wednesday)");
  }
}

// Bootstrap ownerMint() is a one-time, irreversible on-chain action. Skippable
// with --yes/-y (or DEPLOY_CONFIRM=yes) for non-interactive/CI use, but never
// silently auto-approved on mainnet.
async function confirmOwnerMint(networkName: string): Promise<boolean> {
  const autoApprove =
    process.argv.includes("--yes") ||
    process.argv.includes("-y") ||
    process.env.DEPLOY_CONFIRM === "yes";

  if (networkName === "mainnet") {
    console.log("⚠️  You are about to call ownerMint() on MAINNET.");
    console.log("⚠️  This mints the full 555.555 token bootstrap supply and cannot be undone.\n");
    if (autoApprove) {
      throw new Error(
        "Refusing to auto-approve ownerMint() on mainnet via --yes/DEPLOY_CONFIRM. Confirm interactively instead."
      );
    }
  } else if (autoApprove) {
    return true;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `Proceed with ownerMint() on "${networkName}"? Type "yes" to continue: `
    );
    return answer.trim().toLowerCase() === "yes";
  } finally {
    rl.close();
  }
}

async function main() {
  console.log("🚀 Deploying MMMMM Token to Sepolia Testnet...\n");

  // Use Hardhat 3 async pattern
  const { ethers, networkName } = await hre.network.connect();

  const deployer = new SepoliaDeployer(ethers);

  // Check balance
  await deployer.checkBalance();

  // Deploy contract
  const deployment = await deployer.deployContract();

  // Initialize with ownerMint
  const confirmed = await confirmOwnerMint(networkName);
  if (!confirmed) {
    console.log("\n⏭️  Skipping ownerMint(). Contract is deployed but has zero supply.");
    console.log(`📍 Contract Address: ${deployment.address}`);
    console.log(`   Call ownerMint() manually later once you're ready.\n`);
    return;
  }
  await deployer.initializeContract(deployment.address);

  // Get contract info
  const [signer] = await ethers.getSigners();
  const info = await deployer.getContractInfo(deployment.address);

  // Print summary
  deployer.printSummary(deployment, info, signer.address);

  // Verify on Etherscan
  await deployer.verifyContract(deployment.address);

  // Print next steps
  deployer.printNextSteps(deployment.address);
}

main().catch((error) => {
  console.error("❌ Error:", error);
  process.exitCode = 1;
});
