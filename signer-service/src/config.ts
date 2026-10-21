import { isAddress, getAddress } from "ethers";

export interface Config {
  port: number;
  rpcUrl: string;
  contractAddress: string;
  signerPrivateKey: string;
  captchaMode: "turnstile" | "disabled";
  turnstileSecret: string;
  allowedOrigin: string;
  trustProxy: boolean;
  rateLimitPerWindow: number;
  rateLimitWindowMs: number;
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
    allowedOrigin: env.ALLOWED_ORIGIN ?? "",
    trustProxy: env.TRUST_PROXY === "true",
    rateLimitPerWindow: positiveInt(env, "RATE_LIMIT_PER_WINDOW", 10),
    rateLimitWindowMs: positiveInt(env, "RATE_LIMIT_WINDOW_MS", 600_000),
  };
}
