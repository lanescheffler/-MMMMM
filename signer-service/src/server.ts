import express from "express";
import { Wallet } from "ethers";
import { Authorizer, AuthorizationError } from "./authorize.ts";
import { captchaDisabled, turnstileVerifier } from "./captcha.ts";
import { connectChain, readMintSigner } from "./chain.ts";
import { loadConfig } from "./config.ts";
import { RateLimiter } from "./rateLimit.ts";

const LOCAL_CHAIN_ID = 31337n;
const SIGNER_RECHECK_MS = 60_000;

const config = loadConfig();
const { chain, info } = await connectChain(config.rpcUrl, config.contractAddress);
const wallet = new Wallet(config.signerPrivateKey);

if (wallet.address !== info.mintSigner) {
  console.error(`SIGNER_PRIVATE_KEY is ${wallet.address}, but the contract's mintSigner is ${info.mintSigner}. Refusing to start.`);
  process.exit(1);
}
if (config.captchaMode === "disabled" && info.chainId !== LOCAL_CHAIN_ID) {
  console.error("CAPTCHA_MODE=disabled is only allowed on a local chain (chainId 31337). Refusing to start.");
  process.exit(1);
}
if (!config.etherscanApiKey && info.chainId !== LOCAL_CHAIN_ID) {
  console.warn("ETHERSCAN_API_KEY is not set: wallet age verification will be skipped. Set it for mainnet.");
}

// If the owner rotates mintSigner on-chain, stop issuing signatures the contract would reject.
let signerCurrent = true;
setInterval(async () => {
  try {
    signerCurrent = (await readMintSigner(config.rpcUrl, config.contractAddress)) === wallet.address;
    if (!signerCurrent) console.error("On-chain mintSigner no longer matches this service's key; refusing new authorizations.");
  } catch (error) {
    console.error("mintSigner recheck failed:", error);
  }
}, SIGNER_RECHECK_MS).unref();

const authorizer = new Authorizer({
  chain,
  info,
  wallet,
  verifyCaptcha:
    config.captchaMode === "disabled"
      ? captchaDisabled
      : turnstileVerifier(config.turnstileSecret, config.turnstileHostname),
  maxPerIpPerWeek: config.maxAuthorizationsPerIpPerWeek,
  minWalletAgeDays: config.minWalletAgeDays,
  etherscanApiKey: config.etherscanApiKey,
});
const limiter = new RateLimiter(config.rateLimitPerWindow, config.rateLimitWindowMs);

const app = express();
// Only trust X-Forwarded-For from the configured proxies; trusting it without a proxy lets clients spoof their IP.
if (config.trustProxyHops > 0) app.set("trust proxy", config.trustProxyHops);
app.disable("x-powered-by");
app.use(express.json({ limit: "2kb" }));
app.use((req, res, next) => {
  if (config.allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", config.allowedOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get("/health", async (_req, res) => {
  try {
    const { open, week } = await chain.currentWeek();
    res.json({
      ok: signerCurrent,
      contract: info.verifyingContract,
      chainId: info.chainId.toString(),
      signer: wallet.address,
      windowOpen: open,
      week: week.toString(),
    });
  } catch (error) {
    console.error("health check failed:", error);
    res.status(503).json({ ok: false, error: "rpc_unavailable" });
  }
});

app.post("/authorize", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!limiter.allow(ip)) {
    res.status(429).json({ error: "rate_limited", message: "too many requests, try again later" });
    return;
  }
  if (!signerCurrent) {
    res.status(503).json({ error: "signer_rotated", message: "service key no longer matches the contract" });
    return;
  }
  try {
    const authorization = await authorizer.authorize(
      req.body?.account,
      req.body?.captchaToken,
      req.body?.message,
      req.body?.signature,
      ip
    );
    console.log(`authorized ${authorization.account} for week ${authorization.week}`);
    res.json(authorization);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      res.status(error.status).json({ error: error.code, message: error.message });
      return;
    }
    console.error("authorize failed:", error);
    res.status(500).json({ error: "internal_error" });
  }
});

// Replaces Express's default handler, which echoes stack traces outside NODE_ENV=production.
app.use((error: { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error("unhandled error:", error);
  res.status(status).json({ error: status === 500 ? "internal_error" : (error.type ?? "bad_request") });
});

app.listen(config.port, () => {
  console.log(`signer-service listening on :${config.port} for ${info.verifyingContract} (chainId ${info.chainId})`);
});
