# MMMMM mint site

A static site: `index.html` (mint page), `whitepaper.html` (the white paper), `style.css`, `app.js`, and `config.js` for settings. There's no build step. `vendor/ethers.umd.min.js` is ethers 6.16.0, copied in so the page loads no third-party scripts except Cloudflare Turnstile.

## Run locally

```bash
# terminal 1: the site
cd website && python3 -m http.server 5173 --bind 127.0.0.1
# terminal 2: the signer service, allowing the local site
cd signer-service && ALLOWED_ORIGIN=http://localhost:5173 npm start
```

Open http://localhost:5173. Use `localhost` (not `127.0.0.1`) so the origin matches `ALLOWED_ORIGIN`.

## How a mint works

1. The page reads the contract through `rpcUrl` to show the countdown, or how many of this week's 555 are left.
2. **MINT** connects the wallet and switches it to `chainId`.
3. Turnstile runs, then the page posts `{account, captchaToken}` to `signerUrl/authorize`.
4. The page checks the authorization is for this wallet, contract and chain, then sends `mint(account, deadline, signature)` from the user's wallet.

## Going to mainnet

Edit `config.js`:
- `chainId: 1`, `chainName: "Ethereum"`, `explorerUrl: "https://etherscan.io"`
- `contractAddress`: from `deployments/mainnet/MikeMikeMikeMikeMikesTokenV2.json`
- `rpcUrl`: a mainnet RPC. If you use an Alchemy key here, restrict it to your domain in the Alchemy dashboard, since anyone can read it from the page.
- `signerUrl`: your signer service's public HTTPS URL
- `turnstileSiteKey`: your real Turnstile site key (and the matching secret in the signer service's `.env`, plus `TURNSTILE_HOSTNAME`)
- `newsletterUrl`: your newsletter provider's form endpoint (the form posts a field named `email`)

Also tighten `connect-src` in the Content-Security-Policy in `index.html` to your real RPC and signer URLs.

Browsers cache `config.js`. After changing it, hard-refresh, or have your web server send `Cache-Control: no-cache` for it.
