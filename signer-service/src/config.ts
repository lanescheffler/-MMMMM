import { isAddress, getAddress } from "ethers";

export interface Config {
  port: number;
  rpcUrl: string;
  contractAddress: string;
  signerPrivateKey: string;
  captchaMode: "turnstile" | "disabled";
  turnstileSecret: string;
  turnstileHostname: string;
  allowedOrigin: string;
  /** Number of reverse-proxy hops in front of the service whose X-Forwarded-For is trusted; 0 = none. */
  trustProxyHops: number;
  rateLimitPerWindow: number;
  rateLimitWindowMs: number;
  maxAuthorizationsPerIpPerWeek: number;
  /** Minimum wallet age in days; accounts younger than this are rejected. */
  minWalletAgeDays: number;
  /** Etherscan API key for wallet age verification (optional; if not set, age check is skipped). */
  etherscanApiKey: string;
}

function proxyHops(env: NodeJS.ProcessEnv): number {
  const raw = env.TRUST_PROXY;
  if (raw === undefined || raw === "" || raw === "false") return 0;
  if (raw === "true") return 1;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error('TRUST_PROXY must be "false", "true" or a hop count');
  return value;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing required env var ${name}`);
  return value;
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const contractAddress = required(env, "CONTRACT_ADDRESS");
  if (!isAddress(contractAddress)) throw new Error("CONTRACT_ADDRESS is not a valid address");

  const signerPrivateKey = required(env, "SIGNER_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(signerPrivateKey)) throw new Error("SIGNER_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key");

  const captchaMode = env.CAPTCHA_MODE ?? "turnstile";
  if (captchaMode !== "turnstile" && captchaMode !== "disabled") {
    throw new Error('CAPTCHA_MODE must be "turnstile" or "disabled"');
  }
  const turnstileSecret = env.TURNSTILE_SECRET ?? "";
  if (captchaMode === "turnstile" && !turnstileSecret) throw new Error("TURNSTILE_SECRET is required when CAPTCHA_MODE=turnstile");

  return {
    port: positiveInt(env, "PORT", 8787),
    rpcUrl: required(env, "RPC_URL"),
    contractAddress: getAddress(contractAddress),
    signerPrivateKey,
    captchaMode,
    turnstileSecret,
    turnstileHostname: env.TURNSTILE_HOSTNAME ?? "",
    allowedOrigin: env.ALLOWED_ORIGIN ?? "",
    trustProxyHops: proxyHops(env),
    rateLimitPerWindow: positiveInt(env, "RATE_LIMIT_PER_WINDOW", 10),
    rateLimitWindowMs: positiveInt(env, "RATE_LIMIT_WINDOW_MS", 600_000),
    maxAuthorizationsPerIpPerWeek: positiveInt(env, "MAX_AUTHORIZATIONS_PER_IP_PER_WEEK", 3),
    minWalletAgeDays: positiveInt(env, "MIN_WALLET_AGE_DAYS", 30),
    etherscanApiKey: env.ETHERSCAN_API_KEY ?? "",
  };
}
