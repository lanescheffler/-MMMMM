import { isAddress } from "ethers";

/**
 * Checks if an account is old enough (has been on-chain for at least minAgeDays).
 * Uses Etherscan API if apiKey is provided; falls back to allowing any account.
 * On local chains (chainId 31337), always returns true (for testing).
 */
export async function checkWalletAge(
  account: string,
  minAgeDays: number,
  chainId: bigint,
  etherscanApiKey: string | undefined,
  etherscanUrl: string = "https://api.etherscan.io/api"
): Promise<boolean> {
  if (!isAddress(account)) {
    throw new Error("account must be a valid address");
  }

  // Local chain: always pass
  if (chainId === 31337n) return true;

  // No API key: allow (cannot verify, so don't block)
  if (!etherscanApiKey) return true;

  const minAgeSeconds = minAgeDays * 24 * 3600;
  const now = Math.floor(Date.now() / 1000);
  const minCreatedAt = now - minAgeSeconds;

  try {
    const params = new URLSearchParams({
      module: "account",
      action: "txlist",
      address: account,
      startblock: "0",
      endblock: "99999999",
      sort: "asc",
      apikey: etherscanApiKey,
    });

    const response = await fetch(`${etherscanUrl}?${params}`, {
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.warn(`Etherscan check failed with status ${response.status}, allowing mint`);
      return true;
    }

    const data = (await response.json()) as {
      status: string;
      message: string;
      result: Array<{ timeStamp: string }>;
    };

    // If no transactions found, treat as new account (reject)
    if (data.status !== "1" || !Array.isArray(data.result) || data.result.length === 0) {
      return false;
    }

    // First transaction's timestamp
    const firstTxTime = parseInt(data.result[0]!.timeStamp, 10);
    if (!Number.isFinite(firstTxTime)) {
      console.warn("Could not parse first tx timestamp, allowing mint");
      return true;
    }

    return firstTxTime <= minCreatedAt;
  } catch (error) {
    console.warn("Wallet age check failed:", error, "allowing mint");
    return true;
  }
}
