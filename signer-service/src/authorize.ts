import { getAddress, isAddress, type TypedDataDomain, type TypedDataField } from "ethers";
import type { CaptchaVerifier } from "./captcha.ts";
import type { ContractInfo, MintChain } from "./chain.ts";
import { verifySiwe } from "./siwe.ts";
import { checkWalletAge } from "./walletAge.ts";

export const MINT_TYPES = {
  MintAuthorization: [
    { name: "account", type: "address" },
    { name: "week", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

const WEEK = 7n * 24n * 3600n;
const WINDOW = 50n * 3600n;

export interface Authorization {
  account: string;
  week: string;
  deadline: string;
  signature: string;
  contract: string;
  chainId: string;
}

export class AuthorizationError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Anything that can produce EIP-712 signatures: an ethers Wallet locally, or a KMS-backed signer in production. */
export interface TypedDataSigner {
  readonly address: string;
  signTypedData(
    domain: TypedDataDomain,
    types: Record<string, TypedDataField[]>,
    value: Record<string, unknown>
  ): Promise<string>;
}

export interface AuthorizerDeps {
  chain: MintChain;
  info: ContractInfo;
  wallet: TypedDataSigner;
  verifyCaptcha: CaptchaVerifier;
  /** New authorizations one client IP may obtain per week. Repeat requests for an already-authorized account don't count. */
  maxPerIpPerWeek: number;
  /** Minimum wallet age in days. */
  minWalletAgeDays: number;
  /** Etherscan API key for wallet age verification (optional). */
  etherscanApiKey: string;
}

export class Authorizer {
  private readonly deps: AuthorizerDeps;
  private readonly issued = new Map<string, Authorization>();
  private readonly issuedPerIp = new Map<string, number>();
  private issuedWeek: bigint | undefined;

  constructor(deps: AuthorizerDeps) {
    this.deps = deps;
  }

  async authorize(
    rawAccount: unknown,
    captchaToken: unknown,
    message: unknown,
    signature: unknown,
    ip: string
  ): Promise<Authorization> {
    if (typeof rawAccount !== "string" || !isAddress(rawAccount)) {
      throw new AuthorizationError(400, "invalid_account", "account must be a valid address");
    }
    const account = getAddress(rawAccount);

    // Verify SIWE signature
    if (typeof message !== "string" || !message) {
      throw new AuthorizationError(400, "invalid_message", "message must be a non-empty string");
    }
    if (typeof signature !== "string" || !signature) {
      throw new AuthorizationError(400, "invalid_signature", "signature must be a hex string");
    }
    try {
      verifySiwe(message, signature, account);
    } catch (error) {
      throw new AuthorizationError(401, "signature_invalid", `signature verification failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Check wallet age
    const oldEnough = await checkWalletAge(
      account,
      this.deps.minWalletAgeDays,
      this.deps.info.chainId,
      this.deps.etherscanApiKey
    );
    if (!oldEnough) {
      throw new AuthorizationError(403, "wallet_too_new", `wallet must be at least ${this.deps.minWalletAgeDays} days old`);
    }

    const token = typeof captchaToken === "string" ? captchaToken : undefined;
    if (!(await this.deps.verifyCaptcha(token, ip))) {
      throw new AuthorizationError(403, "captcha_failed", "captcha verification failed");
    }

    const { open, week } = await this.deps.chain.currentWeek();
    if (!open) throw new AuthorizationError(409, "window_closed", "minting is only open Tue 10:00 - Thu 12:00 UTC");
    if (!(await this.deps.chain.canMint(account))) {
      throw new AuthorizationError(409, "not_eligible", "already minted this week, weekly cap reached, or minting paused");
    }

    // One signature per account per week: repeat requests get the same authorization.
    if (this.issuedWeek !== week) {
      this.issued.clear();
      this.issuedPerIp.clear();
      this.issuedWeek = week;
    }
    const existing = this.issued.get(account);
    if (existing) return existing;

    const ipCount = this.issuedPerIp.get(ip) ?? 0;
    if (ipCount >= this.deps.maxPerIpPerWeek) {
      throw new AuthorizationError(429, "ip_weekly_limit", "this network has already claimed its authorizations for this week");
    }
    this.issuedPerIp.set(ip, ipCount + 1);

    const { info, wallet } = this.deps;
    const deadline = info.programStart + week * WEEK + WINDOW;
    const domain = {
      name: info.name,
      version: info.version,
      chainId: info.chainId,
      verifyingContract: info.verifyingContract,
    };
    let mintSignature: string;
    try {
      mintSignature = await wallet.signTypedData(domain, MINT_TYPES, { account, week, deadline });
    } catch (error) {
      this.issuedPerIp.set(ip, (this.issuedPerIp.get(ip) ?? 1) - 1);
      throw error;
    }

    const authorization: Authorization = {
      account,
      week: week.toString(),
      deadline: deadline.toString(),
      signature: mintSignature,
      contract: info.verifyingContract,
      chainId: info.chainId.toString(),
    };
    this.issued.set(account, authorization);
    return authorization;
  }
}
