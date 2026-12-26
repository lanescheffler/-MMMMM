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
  };
}

const ETHEREUM_MAINNET = 1n;
/** Cloudflare's published Turnstile test secrets (always pass / always fail / token spent). */
const TURNSTILE_TEST_SECRET = /^[123]x0+AA$/;

/**
 * Settings that are optional on test networks but must be right on mainnet. Each
 * mistake here fails open (shared rate-limit bucket, captcha from any site, test
 * captcha that always passes, a blocked or wide-open CORS policy), so refuse to start.
 */
export function mainnetProblems(config: Config, chainId: bigint): string[] {
  if (chainId !== ETHEREUM_MAINNET) return [];
  const problems: string[] = [];
  if (config.trustProxyHops === 0) {
    problems.push("TRUST_PROXY must be the number of proxies in front of this service (e.g. 1), or every visitor shares one rate limit");
  }
  if (!config.turnstileHostname) problems.push("TURNSTILE_HOSTNAME is required, or captchas solved on any site are accepted");
  if (TURNSTILE_TEST_SECRET.test(config.turnstileSecret)) problems.push("TURNSTILE_SECRET is a Cloudflare test secret");
  if (!/^https:\/\/[^/*\s]+$/.test(config.allowedOrigin)) {
    problems.push("ALLOWED_ORIGIN must be one exact https origin, e.g. https://example.com");
  }
  return problems;
}
