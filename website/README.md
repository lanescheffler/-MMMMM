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

## Leap day jubilee

The **Leap Day Jubilee** box under the mint button talks to the contract directly. It uses no signer service or captcha, and the user's wallet pays the gas.
- **Before a leap window:** it shows the next jubilee date and the reserve built up so far.
- **During the window** (Feb 28 10:00 UTC to Mar 1 12:00 UTC in leap years): **SIGN UP** calls `registerForLeap()`. It's enabled only for wallets with at least 10 Wednesday mints since their last jubilee.
- **After signing up:** each jubilee the wallet joined gets a row showing its share and how much has unlocked. **CLAIM** calls `releaseLeap(year)` for whatever has unlocked so far.

## Networks

`config.js` holds two sets of settings and picks one by hostname:
- **humpdaytoken.online** (and www) gets **Ethereum mainnet**: the live token, `signer.humpdaytoken.online` and the real Turnstile site key.
- **Everything else** (test.humpdaytoken.online, localhost) gets **Sepolia**: the test token, `signer-test.humpdaytoken.online` and Cloudflare's always-pass test key.

The same files serve both sites. Each signer service needs the matching Turnstile secret, and on mainnet also `TURNSTILE_HOSTNAME`, `ALLOWED_ORIGIN` and `TRUST_PROXY` (it refuses to start without them).

`rpcUrl` is a public read-only RPC. If you switch it to an Alchemy key, restrict the key to your domain in the Alchemy dashboard, since anyone can read it from the page.

Browsers cache `config.js`. After changing it, hard-refresh, or have your web server send `Cache-Control: no-cache` for it.
