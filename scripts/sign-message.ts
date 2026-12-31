import hre from "hardhat";
import * as readline from "node:readline/promises";

// Signs a plain-text message (EIP-191 personal_sign) with the network's keystore
// account, e.g. Etherscan's "Verify Address Ownership" message for the deployer.
// Nothing is sent to the chain and the private key is never printed.
//
// Usage (run from repo root):
//   npx hardhat run scripts/sign-message.ts --network mainnet
// then paste the message exactly as Etherscan shows it and press Enter.

async function main() {
  const { ethers, networkName } = await hre.network.getOrCreate();
  const [signer] = await ethers.getSigners();
  console.log(`Signing as ${signer.address} (${networkName})`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let message: string;
  try {
    message = (await rl.question("Paste the message to sign, then press Enter:\n")).trim();
  } finally {
    rl.close();
  }
  if (!message) throw new Error("No message given");

  const signature = await signer.signMessage(message);
  if (ethers.verifyMessage(message, signature) !== signer.address) {
    throw new Error("Signature check failed");
  }
  console.log(`\nMessage: ${message}\nSignature:\n${signature}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
