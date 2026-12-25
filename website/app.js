// MMMMM mint page: shows the weekly window, then captcha -> signer service -> mint transaction.
(() => {
  "use strict";

  const cfg = window.MMMMM_CONFIG;
  const { ethers } = window;

  const WEEK = 7 * 24 * 3600;
  const WINDOW = 50 * 3600; // Tue 10:00 UTC to Thu 12:00 UTC
  const LIFETIME_WEEKS = 3796;
  const WEEKLY_CAP = 555;
  const REFRESH_MS = 15_000;

  const ABI = [
    "function mint(address account, uint256 deadline, bytes signature)",
    "function currentWeek() view returns (bool open, uint256 week)",
    "function canMint(address account) view returns (bool)",
    "function weeklyRemaining() view returns (uint256)",
    "function PROGRAM_START() view returns (uint256)",
    "function paused() view returns (bool)",
    "function balanceOf(address account) view returns (uint256)",
    "error MintWindowClosed()",
    "error AuthorizationExpired()",
    "error InvalidAuthorization()",
    "error AlreadyMintedThisWeek()",
    "error WeeklyCapReached()",
    "error EnforcedPause()",
  ];

  const REVERT_MESSAGES = {
    MintWindowClosed: "The hump day window just closed. See you next week!",
    AuthorizationExpired: "Your authorization expired. Click mint again.",
    InvalidAuthorization: "The contract didn't accept the authorization. Try again in a minute.",
    AlreadyMintedThisWeek: "This wallet already minted this week. Come back next Wednesday!",
    WeeklyCapReached: "All 555 tokens for this week are gone. Come back next Wednesday!",
    EnforcedPause: "Minting is paused right now.",
  };

  const SIGNER_MESSAGES = {
    window_closed: "It's not hump day yet. Come back when the window opens!",
    not_eligible: "This wallet can't mint right now: it already minted this week, or this week's 555 are gone.",
    captcha_failed: "The captcha check failed. Please try again.",
    rate_limited: "Too many tries from your network. Wait a few minutes and try again.",
    signer_rotated: "Minting is being updated. Please try again shortly.",
    invalid_account: "That wallet address doesn't look right.",
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const el = {
    lcdLabel: $("lcd-label"),
    lcdValue: $("lcd-value"),
    lcdSub: $("lcd-sub"),
    mintBtn: $("mint-btn"),
    captcha: $("captcha"),
    wallet: $("wallet"),
    msg: $("msg"),
    newsletter: $("newsletter"),
    newsletterMsg: $("newsletter-msg"),
    email: $("email"),
    chainName: $("chain-name"),
    contractLink: $("contract-link"),
  };

  class UserError extends Error {}

  // ---------- State ----------
  // One call per HTTP request: free public RPCs often reject batched requests.
  const readProvider = new ethers.JsonRpcProvider(cfg.rpcUrl, cfg.chainId, { staticNetwork: true, batchMaxCount: 1 });
  const reader = new ethers.Contract(cfg.contractAddress, ABI, readProvider);
  const state = {
    programStart: null, // seconds
    open: false,
    remaining: null,
    paused: false,
    account: null,
    canMint: null,
    balance: null,
    busy: false,
    rpcDown: false,
  };

  // ---------- Helpers ----------
  const now = () => Math.floor(Date.now() / 1000);
  const short = (addr) => `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  const pad = (n) => String(n).padStart(2, "0");

  function countdown(seconds) {
    const s = Math.max(0, seconds);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${d > 0 ? `${d}d ` : ""}${pad(h)}:${pad(m)}:${pad(s % 60)}`;
  }

  function localTime(ts) {
    return new Date(ts * 1000).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  /** Where we are in the weekly schedule, from the local clock. The chain stays the authority. */
  function schedule(t) {
    const start = state.programStart;
    if (t < start) return { phase: "before", at: start };
    const elapsed = t - start;
    const week = Math.floor(elapsed / WEEK);
    if (week >= LIFETIME_WEEKS) return { phase: "ended" };
    if (elapsed % WEEK < WINDOW) return { phase: "open", at: start + week * WEEK + WINDOW };
    if (week + 1 >= LIFETIME_WEEKS) return { phase: "ended" };
    return { phase: "closed", at: start + (week + 1) * WEEK };
  }

  function setMsg(text, kind = "", extra = []) {
    el.msg.className = `msg ${kind}`.trim();
    el.msg.replaceChildren(document.createTextNode(text), ...extra);
  }

  function link(href, text) {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = text;
    return a;
  }

  // ---------- Status display ----------
  function renderLcd() {
    if (state.rpcDown && state.programStart === null) {
      el.lcdLabel.textContent = "No signal";
      el.lcdValue.textContent = "--:--:--";
      el.lcdSub.textContent = "Can't reach the blockchain right now. Retrying...";
      return;
    }
    if (state.programStart === null) return;

    const s = schedule(now());
    if (s.phase === "ended") {
      el.lcdLabel.textContent = "The hump days are over";
      el.lcdValue.textContent = "73 YRS";
      el.lcdSub.textContent = "All 3,796 Wednesdays have been minted.";
      return;
    }
    if (state.paused) {
      el.lcdLabel.textContent = "Minting paused";
      el.lcdValue.textContent = "PAUSED";
      el.lcdSub.textContent = "Hang tight. Transfers still work.";
      return;
    }
    if (s.phase === "open") {
      el.lcdLabel.textContent = "★ It's hump day! ★";
      el.lcdValue.textContent = state.remaining === null ? "..." : `${state.remaining}/${WEEKLY_CAP} LEFT`;
      el.lcdSub.textContent = `Window closes in ${countdown(s.at - now())}`;
      return;
    }
    el.lcdLabel.textContent = s.phase === "before" ? "First hump day in" : "Next hump day in";
    el.lcdValue.textContent = countdown(s.at - now());
    el.lcdSub.textContent = `Opens ${localTime(s.at)} your time (Tue 10:00 UTC)`;
  }

  function renderWallet() {
    if (!state.account) {
      el.wallet.textContent = window.ethereum ? "" : "You'll need a wallet like MetaMask to mint.";
      return;
    }
    const parts = [`Connected: ${short(state.account)}`];
    if (state.balance !== null) parts.push(`You have ${ethers.formatUnits(state.balance, 18).replace(/\.0$/, "")} $MMMMM`);
    if (state.open && state.canMint === false) parts.push("Already minted this week ✔");
    el.wallet.textContent = parts.join(" · ");
  }

  async function refresh() {
    try {
      if (state.programStart === null) state.programStart = Number(await reader.PROGRAM_START());
      const [[open], remaining, paused] = await Promise.all([reader.currentWeek(), reader.weeklyRemaining(), reader.paused()]);
      state.open = open;
      state.remaining = Number(ethers.formatUnits(remaining, 18));
      state.paused = paused;
      if (state.account) {
        const [can, bal] = await Promise.all([reader.canMint(state.account), reader.balanceOf(state.account)]);
        state.canMint = can;
        state.balance = bal;
      }
      state.rpcDown = false;
    } catch (error) {
      console.error("status refresh failed:", error);
      state.rpcDown = true;
    }
    renderLcd();
    renderWallet();
  }

  // ---------- Wallet ----------
  async function connectWallet() {
    if (!window.ethereum) {
      throw new UserError("No wallet found. Install MetaMask (or another Ethereum wallet) and reload this page.");
    }
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    if (!accounts || accounts.length === 0) throw new UserError("No wallet account was shared.");
    state.account = ethers.getAddress(accounts[0]);

    const wanted = "0x" + cfg.chainId.toString(16);
    const current = await window.ethereum.request({ method: "eth_chainId" });
    if (current.toLowerCase() !== wanted) {
      setMsg(`Switching your wallet to ${cfg.chainName}...`);
      await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: wanted }] });
    }
    return state.account;
  }

  // ---------- Captcha (Cloudflare Turnstile) ----------
  let widgetId = null;
  let captchaWaiter = null;

  function settleCaptcha(fn) {
    const waiter = captchaWaiter;
    captchaWaiter = null;
    if (waiter) fn(waiter);
  }

  window.onTurnstileLoad = () => {
    widgetId = window.turnstile.render(el.captcha, {
      sitekey: cfg.turnstileSiteKey,
      execution: "execute",
      appearance: "interaction-only",
      callback: (token) => settleCaptcha((w) => w.resolve(token)),
      "error-callback": () => settleCaptcha((w) => w.reject(new UserError("The captcha couldn't load. Please try again."))),
      "timeout-callback": () => settleCaptcha((w) => w.reject(new UserError("The captcha timed out. Please try again."))),
    });
  };

  function getCaptchaToken() {
    if (!window.turnstile || widgetId === null) {
      return Promise.reject(new UserError("The captcha hasn't loaded. Turn off ad blockers for this page and reload."));
    }
    return new Promise((resolve, reject) => {
      captchaWaiter = { resolve, reject };
      window.turnstile.reset(widgetId);
      window.turnstile.execute(widgetId);
    });
  }

  // ---------- Signer service ----------
  async function requestAuthorization(account, captchaToken) {
    let res;
    try {
      res = await fetch(`${cfg.signerUrl.replace(/\/+$/, "")}/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account, captchaToken }),
      });
    } catch {
      throw new UserError("Can't reach the mint server right now. Please try again in a minute.");
    }
    let body = {};
    try {
      body = await res.json();
    } catch {}
    if (!res.ok) {
      throw new UserError(SIGNER_MESSAGES[body.error] || "The mint server couldn't authorize this mint. Please try again.");
    }
    // Never forward an authorization for a different wallet, contract or chain.
    const sameAccount = typeof body.account === "string" && body.account.toLowerCase() === account.toLowerCase();
    const sameContract = typeof body.contract === "string" && body.contract.toLowerCase() === cfg.contractAddress.toLowerCase();
    if (!sameAccount || !sameContract || String(body.chainId) !== String(cfg.chainId)) {
      throw new UserError("The mint server sent back an authorization that doesn't match. Not sending it.");
    }
    return body;
  }

  // ---------- Mint ----------
  function explainError(error) {
    if (error instanceof UserError) return error.message;
    if (error?.code === "ACTION_REJECTED" || error?.code === 4001 || error?.info?.error?.code === 4001) {
      return "You cancelled in your wallet. No worries, nothing was sent.";
    }
    const name = error?.revert?.name;
    if (name && REVERT_MESSAGES[name]) return REVERT_MESSAGES[name];
    if (error?.code === "INSUFFICIENT_FUNDS") return `Your wallet needs a little ETH on ${cfg.chainName} to pay the gas fee.`;
    console.error("mint failed:", error);
    return "Something went wrong. Please try again.";
  }

  async function addToWallet() {
    try {
      await window.ethereum.request({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: {
            address: cfg.contractAddress,
            symbol: "MMMMM",
            decimals: 18,
            image: new URL("assets/mmmmm-256.png", location.href).href,
          },
        },
      });
    } catch (error) {
      console.error("watchAsset failed:", error);
    }
  }

  async function mint() {
    if (state.busy) return;
    state.busy = true;
    el.mintBtn.disabled = true;
    try {
      setMsg("Connecting your wallet...");
      const account = await connectWallet();
      await refresh();
      if (state.rpcDown) throw new UserError("Can't reach the blockchain right now. Please try again in a minute.");

      const s = state.programStart === null ? null : schedule(now());
      if (s?.phase === "ended") throw new UserError("The 73 years of hump days are over.");
      if (state.paused) throw new UserError("Minting is paused right now.");
      if (!state.open) {
        throw new UserError(s?.at ? `It's not hump day yet. The window opens ${localTime(s.at)} your time.` : "It's not hump day yet.");
      }
      if (state.canMint === false) {
        throw new UserError(state.remaining === 0 ? REVERT_MESSAGES.WeeklyCapReached : REVERT_MESSAGES.AlreadyMintedThisWeek);
      }

      setMsg("Checking you're a human...");
      const captchaToken = await getCaptchaToken();

      setMsg("Getting your mint authorization...");
      const auth = await requestAuthorization(account, captchaToken);

      setMsg("Confirm the mint in your wallet...");
      // The wallet may have been switched to another network since connecting.
      const walletProvider = new ethers.BrowserProvider(window.ethereum);
      if ((await walletProvider.getNetwork()).chainId !== BigInt(cfg.chainId)) {
        throw new UserError(`Your wallet is on the wrong network. Switch it to ${cfg.chainName} and click mint again.`);
      }
      const signer = await walletProvider.getSigner();
      const token = new ethers.Contract(cfg.contractAddress, ABI, signer);
      const tx = await token.mint(auth.account, auth.deadline, auth.signature);

      setMsg("Minting... waiting for the block. ", "", [link(`${cfg.explorerUrl}/tx/${tx.hash}`, "View transaction")]);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new UserError("The mint transaction failed.");

      const party = document.createElement("span");
      party.className = "blink";
      party.textContent = "★ ";
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "linkish";
      addBtn.textContent = "Add $MMMMM to your wallet";
      addBtn.addEventListener("click", addToWallet);
      setMsg("YOU MINTED 1 $MMMMM! Happy hump day! ", "ok", [party, link(`${cfg.explorerUrl}/tx/${tx.hash}`, "Receipt"), document.createTextNode(" · "), addBtn]);
      el.msg.prepend(party.cloneNode(true));
      await refresh();
    } catch (error) {
      setMsg(explainError(error), "error");
    } finally {
      state.busy = false;
      el.mintBtn.disabled = false;
    }
  }

  // ---------- Newsletter ----------
  function setupNewsletter() {
    if (cfg.newsletterUrl) el.newsletter.action = cfg.newsletterUrl;
    el.newsletter.addEventListener("submit", (event) => {
      if (!el.email.checkValidity()) {
        event.preventDefault();
        el.newsletterMsg.textContent = "Please enter a valid email address.";
        return;
      }
      if (!cfg.newsletterUrl) {
        event.preventDefault();
        el.newsletterMsg.textContent = "The humpday newsletter isn't open yet. Check back soon!";
        return;
      }
      el.newsletterMsg.textContent = "Thanks! Check your inbox to confirm.";
    });
  }

  // ---------- One-line title ----------
  function fitTitle() {
    const title = document.querySelector(".wordart.one-line");
    if (!title) return;
    title.style.fontSize = "";
    if (title.scrollWidth > title.clientWidth) {
      const size = parseFloat(getComputedStyle(title).fontSize);
      title.style.fontSize = `${Math.floor(size * (title.clientWidth / title.scrollWidth) * 0.98)}px`;
    }
  }

  // ---------- Start ----------
  fitTitle();
  document.fonts?.ready.then(fitTitle);
  window.addEventListener("resize", fitTitle);
  el.chainName.textContent = cfg.chainName;
  el.contractLink.href = `${cfg.explorerUrl}/address/${cfg.contractAddress}`;
  el.contractLink.textContent = cfg.contractAddress;
  el.mintBtn.addEventListener("click", mint);
  setupNewsletter();

  if (window.ethereum) {
    window.ethereum
      .request({ method: "eth_accounts" })
      .then((accounts) => {
        if (accounts && accounts[0]) {
          state.account = ethers.getAddress(accounts[0]);
          refresh();
        }
      })
      .catch(() => {});
    window.ethereum.on?.("accountsChanged", (accounts) => {
      state.account = accounts && accounts[0] ? ethers.getAddress(accounts[0]) : null;
      state.canMint = null;
      state.balance = null;
      refresh();
    });
  }

  renderWallet();
  refresh();
  setInterval(refresh, REFRESH_MS);
  setInterval(renderLcd, 1000);
})();
