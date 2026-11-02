import { verifyMessage, isAddress, getAddress } from "ethers";

/** Sign-In with Ethereum message for signer proof. */
export interface SiweMessage {
  domain: string;
  statement: string;
  uri: string;
  nonce: string;
  issuedAt: string;
  chainId: string;
}

/**
 * Builds a SIWE message to be signed by the user's wallet.
 * The message proves ownership of the account.
 */
export function buildSiweMessage(
  account: string,
  domain: string = "mmmmm.mint",
  nonce: string = crypto.getRandomValues(new Uint8Array(16)).toString(),
  chainId: string = "11155111"
): string {
  return (
    `${domain} wants you to sign in with your Ethereum account:\n` +
    `${account}\n` +
    `\n` +
    `Prove ownership of your wallet to mint MMMMM tokens.\n` +
    `\n` +
    `URI: https://mmmmm.mint\n` +
    `Version: 1\n` +
    `Chain ID: ${chainId}\n` +
    `Nonce: ${nonce}\n` +
    `Issued At: ${new Date().toISOString()}`
  );
}

/**
 * Verifies a SIWE signature and returns the recovered address.
 * Throws if the signature is invalid or doesn't match the claimed account.
 */
export function verifySiwe(message: string, signature: string, claimedAccount: string): string {
  if (typeof message !== "string" || !message) {
    throw new Error("message must be a non-empty string");
  }
  if (typeof signature !== "string" || !signature.startsWith("0x")) {
    throw new Error("signature must be a 0x-prefixed hex string");
  }
  if (!isAddress(claimedAccount)) {
    throw new Error("claimedAccount must be a valid address");
  }

  const recovered = verifyMessage(message, signature);
  const normalized = getAddress(recovered);
  const expected = getAddress(claimedAccount);

  if (normalized !== expected) {
    throw new Error(`signature does not match account: signed by ${normalized}, claimed ${expected}`);
  }

  return normalized;
}
