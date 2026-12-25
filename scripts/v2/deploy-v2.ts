import hre from "hardhat";
import { verifyContract } from "@nomicfoundation/hardhat-verify/verify";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import * as readline from "node:readline/promises";

// Usage (run from repo root):
//   V2_OWNER=0x... V2_MINT_SIGNER=0x... V2_VESTING_BENEFICIARY=0x... \
//     npx hardhat run --build-profile production scripts/v2/deploy-v2.ts --network sepolia
// Set DEPLOY_CONFIRM=yes to skip the prompt (refused on Ethereum mainnet).

const CONTRACT = "MikeMikeMikeMikeMikesTokenV2";
const FQN = `contracts/v2/${CONTRACT}.sol:${CONTRACT}`;
const MAINNET_CHAIN_ID = 1n;
const LOCAL_CHAIN_ID = 31337n;
const WEEK = 7 * 24 * 3600;
const WINDOW = 50 * 3600;
const WINDOW_EPOCH = 468_000;
const EXPLORERS: Record<string, string> = {
  "1": "https://etherscan.io",
  "11155111": "https://sepolia.etherscan.io",
};

function requireAddress(ethers: any, name: string): string {
  const value = process.env[name];
  if (!value || !ethers.isAddress(value) || value === ethers.ZeroAddress) {
    throw new Error(`${name} must be set to a valid, non-zero address`);
  }
  return ethers.getAddress(value);
}

function fmt(ts: number): string {
  return new Date(ts * 1000).toUTCString();
}

async function confirm(prompt: string, expected: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(prompt)).trim() === expected;
  } finally {
    rl.close();
  }
}

async function main() {
  const { ethers, networkName } = await hre.network.getOrCreate();
  const chainId = (await ethers.provider.getNetwork()).chainId;
  const isMainnet = chainId === MAINNET_CHAIN_ID;
  const isLocal = chainId === LOCAL_CHAIN_ID;

  const owner = requireAddress(ethers, "V2_OWNER");
  const mintSigner = requireAddress(ethers, "V2_MINT_SIGNER");
  const beneficiary = requireAddress(ethers, "V2_VESTING_BENEFICIARY");

  if (!isLocal && hre.globalOptions.buildProfile !== "production") {
    throw new Error("Live deployments must use the optimized build: add --build-profile production");
  }

  const [deployer] = await ethers.getSigners();
  const balance = await ethers.provider.getBalance(deployer.address);
  if (balance === 0n) throw new Error(`Deployer ${deployer.address} has no ETH on ${networkName}`);

  const warnings: string[] = [];
  if (mintSigner === owner) warnings.push("Mint signer equals owner: keep these as separate keys.");
  const ownerIsContract = (await ethers.provider.getCode(owner)) !== "0x";
  if (!isLocal && !ownerIsContract) {
    warnings.push("Owner is an EOA, not a Safe multisig (audit M-01 recommends a Safe).");
    if (isMainnet && process.env.ALLOW_EOA_OWNER !== "yes") {
      throw new Error("Refusing an EOA owner on mainnet. Use a Safe, or set ALLOW_EOA_OWNER=yes to override.");
    }
  }

  const now = Number((await ethers.provider.getBlock("latest"))!.timestamp);
  const k = now <= WINDOW_EPOCH ? 0 : Math.ceil((now - WINDOW_EPOCH) / WEEK);
  const programStart = WINDOW_EPOCH + k * WEEK;
  const inWindow = now >= programStart - WEEK && now < programStart - WEEK + WINDOW;
  if (inWindow) warnings.push("A Wednesday window is open now: deploying skips it (program starts next week).");

  console.log(`\nDeploying ${CONTRACT}`);
  console.log(`  network       ${networkName} (chainId ${chainId})`);
  console.log(`  deployer      ${deployer.address} (${ethers.formatEther(balance)} ETH)`);
  console.log(`  owner         ${owner}${ownerIsContract ? " (contract)" : " (EOA)"}`);
  console.log(`  mint signer   ${mintSigner}`);
  console.log(`  beneficiary   ${beneficiary}`);
  console.log(`  build profile ${hre.globalOptions.buildProfile ?? "default"}`);
  console.log(`  first window  ~${fmt(programStart)}`);
  console.log(`  vesting       starts ~${fmt(now + 182 * 86400)}, linear over 730 days`);
  for (const w of warnings) console.log(`  WARNING: ${w}`);

  const phrase = isMainnet ? "deploy mainnet" : "deploy";
  const autoApproved = process.env.DEPLOY_CONFIRM === "yes" && !isMainnet;
  if (!autoApproved && !(await confirm(`\nType "${phrase}" to continue: `, phrase))) {
    console.log("Aborted. Nothing was deployed.");
    process.exitCode = 1;
    return;
  }

  const token: any = await ethers.deployContract(CONTRACT, [owner, mintSigner, beneficiary]);
  const receipt = await token.deploymentTransaction()!.wait(isLocal ? 1 : 2);
  const address = await token.getAddress();

  const vestingAddress = await token.ownerVesting();
  const vesting: any = await ethers.getContractAt("OwnerVesting", vestingAddress);
  const ownerAllocation = await token.OWNER_ALLOCATION();
  const checks: [string, boolean][] = [
    ["owner", (await token.owner()) === owner],
    ["mint signer", (await token.mintSigner()) === mintSigner],
    ["vesting beneficiary", (await vesting.owner()) === beneficiary],
    ["vesting balance", (await token.balanceOf(vestingAddress)) === ownerAllocation],
    ["total supply", (await token.totalSupply()) === ownerAllocation],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length > 0) throw new Error(`Post-deploy checks FAILED: ${failed.join(", ")}`);

  const programStartOnChain = Number(await token.PROGRAM_START());
  const vestingStart = Number(await vesting.start());
  const vestingDuration = Number(await vesting.duration());

  let commit = "unknown";
  try {
    commit = execSync("git rev-parse HEAD").toString().trim();
  } catch {}

  const record = {
    contract: CONTRACT,
    address,
    ownerVesting: vestingAddress,
    network: networkName,
    chainId: chainId.toString(),
    deployer: deployer.address,
    txHash: receipt!.hash,
    blockNumber: receipt!.blockNumber,
    constructorArgs: [owner, mintSigner, beneficiary],
    programStart: programStartOnChain,
    programStartUtc: fmt(programStartOnChain),
    vestingStart,
    vestingDuration,
    buildProfile: hre.globalOptions.buildProfile ?? "default",
    gitCommit: commit,
    deployedAt: new Date().toISOString(),
  };
  const dir = `deployments/${networkName}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${CONTRACT}.json`, JSON.stringify(record, null, 2) + "\n");

  const explorer = EXPLORERS[chainId.toString()];
  console.log(`\nDeployed and checked (${checks.length}/${checks.length} post-deploy checks passed)`);
  console.log(`  token         ${address}`);
  console.log(`  ownerVesting  ${vestingAddress}`);
  console.log(`  first window  ${fmt(programStartOnChain)}`);
  console.log(`  record        ${dir}/${CONTRACT}.json`);
  if (explorer) console.log(`  explorer      ${explorer}/address/${address}`);

  if (isLocal) return;
  const verifyCommands = [
    `npx hardhat verify --build-profile production --network ${networkName} ${address} ${owner} ${mintSigner} ${beneficiary}`,
    `npx hardhat verify --build-profile production --network ${networkName} ${vestingAddress} ${beneficiary} ${vestingStart} ${vestingDuration}`,
  ];
  if (!process.env.ETHERSCAN_API_KEY) {
    console.log("\nETHERSCAN_API_KEY not set; verify later with:");
    verifyCommands.forEach((c) => console.log(`  ${c}`));
    return;
  }
  console.log("\nWaiting 30s for the explorer to index, then verifying...");
  await new Promise((r) => setTimeout(r, 30_000));
  try {
    await verifyContract({ address, constructorArgs: [owner, mintSigner, beneficiary], contract: FQN }, hre);
    await verifyContract(
      {
        address: vestingAddress,
        constructorArgs: [beneficiary, vestingStart, vestingDuration],
        contract: "contracts/v2/OwnerVesting.sol:OwnerVesting",
      },
      hre
    );
    console.log("Verified both contracts.");
  } catch (error: any) {
    console.log(`Verification failed (${error.message}). Retry with:`);
    verifyCommands.forEach((c) => console.log(`  ${c}`));
  }
}

main().catch((error) => {
  console.error(`Deployment failed: ${error.message}`);
  process.exitCode = 1;
});
