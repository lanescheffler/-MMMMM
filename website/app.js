// MMMMM mint page: shows the weekly window, then captcha -> signer service -> mint transaction.
// Also the leap day jubilee: sign up during the leap window, then claim the share as it unlocks.
(() => {
  "use strict";

  const cfg = window.MMMMM_CONFIG;
  const { ethers } = window;

  const WEEK = 7 * 24 * 3600;
  const WINDOW = 50 * 3600; // Tue 10:00 UTC to Thu 12:00 UTC
  const LIFETIME_WEEKS = 3796;
  const WEEKLY_CAP = 555;
  const REFRESH_MS = 15_000;
  const LEAP_REFRESH_MS = 60_000;
  const LEAP_LOYALTY_MIN = 10n;
  const LEAP_TOKENS_PER_WEDNESDAY = 5n * 10n ** 18n;
  const LEAP_STREAM = 52 * WEEK;
  const LEAP_OPEN_OFFSET = 14 * 3600; // Feb 28 10:00 UTC
  const LEAP_CLOSE_OFFSET = 36 * 3600; // Mar 1 12:00 UTC

  const ABI = [
    "function mint(address account, uint256 deadline, bytes signature)",
    "function currentWeek() view returns (bool open, uint256 week)",
    "function canMint(address account) view returns (bool)",
    "function weeklyRemaining() view returns (uint256)",
    "function PROGRAM_START() view returns (uint256)",
    "function paused() view returns (bool)",
    "function balanceOf(address account) view returns (uint256)",
    "function registerForLeap()",
    "function releaseLeap(uint256 year)",
    "function currentLeapWindow() view returns (bool open, uint256 year)",
    "function currentLeapPool() view returns (uint256)",
    "function loyaltyWeight(address account) view returns (uint256)",
    "function lastLeapYear() view returns (uint256)",
    "function leapEvents(uint256 year) view returns (uint128 pool, uint64 closesAt, bool snapshotted, bool finalized, uint256 totalWeight)",
    "function leapClaims(uint256 year, address account) view returns (uint128 weight, uint128 released)",
    "function leapReleasable(address account, uint256 year) view returns (uint256)",
    "error MintWindowClosed()",
    "error AuthorizationExpired()",
    "error InvalidAuthorization()",
    "error AlreadyMintedThisWeek()",
    "error WeeklyCapReached()",
    "error EnforcedPause()",
    "error LeapWindowClosed()",
    "error AlreadyRegistered()",
    "error InsufficientLoyalty()",
    "error NothingToRelease()",
    "error EmptyLeapPool()",
  ];

  const REVERT_MESSAGES = {
    MintWindowClosed: "The hump day window just closed. See you next week!",
    AuthorizationExpired: "Your authorization expired. Click mint again.",
    InvalidAuthorization: "The contract didn't accept the authorization. Try again in a minute.",
    AlreadyMintedThisWeek: "This wallet already minted this week. Come back next Wednesday!",
    WeeklyCapReached: "All 555 tokens for this week are gone. Come back next Wednesday!",
    EnforcedPause: "Minting is paused right now.",
    LeapWindowClosed: "Jubilee signup isn't open right now.",
    AlreadyRegistered: "This wallet is already signed up for this jubilee.",
    InsufficientLoyalty: "You need at least 10 Wednesday mints since your last jubilee to sign up.",
    NothingToRelease: "Nothing new has unlocked since your last claim. Check back later.",
    EmptyLeapPool: "The reserve is empty, so there's no jubilee this time. Your Wednesdays carry over to the next one.",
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
    leapStatus: $("leap-status"),
    leapYou: $("leap-you"),
    leapBtn: $("leap-btn"),
    leapClaims: $("leap-claims"),
    leapMsg: $("leap-msg"),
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
    leap: {
      loaded: false,
      open: false,
      year: null,
      lastYear: 0, // most recent leap year whose signup has started
      pool: null, // the snapshotted pool once signup has started, else what a signup now would lock in
      event: null, // { pool, closesAt, snapshotted, totalWeight } for the open year
      weight: null, // the connected wallet's Wednesdays since its last jubilee
      claims: [], // { year, weight, released, share, releasable, closesAt }
    },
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

  function setMsg(text, kind = "", extra = [], target = el.msg) {
    target.className = `msg ${kind}`.trim();
    target.replaceChildren(document.createTextNode(text), ...extra);
  }

  const setLeapMsg = (text, kind = "", extra = []) => setMsg(text, kind, extra, el.leapMsg);

  /** Whole tokens with at most 2 decimals, e.g. "1,234.5". */
  function fmtToken(wei) {
    return Number(ethers.formatUnits(wei, 18)).toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  function localDate(ts) {
    return new Date(ts * 1000).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  }

  const isLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

  /** The next leap signup window that hasn't closed yet, from the local clock. */
  function nextLeapWindow(t) {
    for (let y = new Date(t * 1000).getUTCFullYear(); ; y++) {
      if (!isLeapYear(y)) continue;
      const feb29 = Date.UTC(y, 1, 29) / 1000;
      if (feb29 + LEAP_CLOSE_OFFSET > t) return { year: y, opensAt: feb29 - LEAP_OPEN_OFFSET, closesAt: feb29 + LEAP_CLOSE_OFFSET };
    }
  }

  /** A wallet's share of a leap pool: pro rata by weight, at most 5 tokens per Wednesday. Mirrors the contract. */
  function leapShare(event, weight) {
    if (event.totalWeight === 0n) return 0n;
    const ceiling = event.totalWeight * LEAP_TOKENS_PER_WEDNESDAY;
    const effective = event.pool < ceiling ? event.pool : ceiling;
    return (effective * weight) / event.totalWeight;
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
    if (state.balance !== null) parts.push(`You have ${fmtToken(state.balance)} $MMMMM`);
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

  /** The token contract, signed by the connected wallet, after checking it's still on the right network. */
  async function walletContract() {
    // The wallet may have been switched to another network since connecting.
    const walletProvider = new ethers.BrowserProvider(window.ethereum);
    if ((await walletProvider.getNetwork()).chainId !== BigInt(cfg.chainId)) {
      throw new UserError(`Your wallet is on the wrong network. Switch it to ${cfg.chainName} and try again.`);
    }
    return new ethers.Contract(cfg.contractAddress, ABI, await walletProvider.getSigner());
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

  /** Mobile wallets often ignore wallet_watchAsset, so always show the manual steps too. */
  function showImportHint() {
    if (el.msg.querySelector(".import-hint")) return;
    const hint = document.createElement("span");
    hint.className = "import-hint";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "linkish";
    copy.textContent = "Copy address";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cfg.contractAddress);
        copy.textContent = "Copied!";
      } catch {
        copy.textContent = "Copy failed, select it above";
      }
    });
    const addr = document.createElement("code");
    addr.textContent = cfg.contractAddress;
    hint.append(
      document.createElement("br"),
      document.createTextNode("No popup? In your wallet tap Import tokens, choose Custom token, and paste: "),
      addr,
      document.createTextNode(" "),
      copy,
    );
    el.msg.append(hint);
  }

  async function addToWallet() {
    showImportHint();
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
      const token = await walletContract();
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
      await Promise.all([refresh(), refreshLeap()]);
    } catch (error) {
      setMsg(explainError(error), "error");
    } finally {
      state.busy = false;
      el.mintBtn.disabled = false;
    }
  }

  // ---------- Leap day jubilee ----------
  async function refreshLeap() {
    const leap = state.leap;
    try {
      const [[open, year], pool, lastYear] = await Promise.all([reader.currentLeapWindow(), reader.currentLeapPool(), reader.lastLeapYear()]);
      leap.open = open;
      leap.year = Number(year);
      leap.lastYear = Number(lastYear);
      leap.pool = pool;
      leap.event = null;
      if (open) {
        const e = await reader.leapEvents(year);
        leap.event = { pool: e[0], closesAt: Number(e[1]), snapshotted: e[2], totalWeight: e[4] };
      }

      if (state.account) {
        const account = state.account;
        const weight = await reader.loyaltyWeight(account);
        const claims = [];
        if (state.programStart !== null) {
          // Every leap year since the program started that has a pool, oldest first.
          for (let y = new Date(state.programStart * 1000).getUTCFullYear(); y <= Number(lastYear); y++) {
            if (!isLeapYear(y)) continue;
            const c = await reader.leapClaims(y, account);
            if (c[0] === 0n) continue;
            const [e, releasable] = await Promise.all([reader.leapEvents(y), reader.leapReleasable(account, y)]);
            const event = { pool: e[0], closesAt: Number(e[1]), totalWeight: e[4] };
            claims.push({ year: y, weight: c[0], released: c[1], share: leapShare(event, c[0]), releasable, closesAt: event.closesAt });
          }
        }
        if (account !== state.account) return; // the wallet changed while reading
        leap.weight = weight;
        leap.claims = claims;
      } else {
        leap.weight = null;
        leap.claims = [];
      }
      leap.loaded = true;
    } catch (error) {
      console.error("jubilee refresh failed:", error);
    }
    renderLeap();
  }

  function renderLeap() {
    const leap = state.leap;
    if (!leap.loaded || state.programStart === null) {
      el.leapStatus.textContent = state.rpcDown ? "Can't reach the blockchain right now. Retrying..." : "Loading...";
      el.leapBtn.hidden = true;
      return;
    }

    const t = now();
    const programEnd = state.programStart + LIFETIME_WEEKS * WEEK;
    const signedUp = leap.open && leap.claims.find((c) => c.year === leap.year);
    const reserve = `${fmtToken(leap.pool)} $MMMMM`;

    if (leap.open) {
      const closesAt = leap.event.snapshotted ? leap.event.closesAt : nextLeapWindow(t).closesAt;
      const signups = leap.event.snapshotted ? ` · ${leap.event.totalWeight} Wednesdays signed up so far` : "";
      if (!leap.event.snapshotted && leap.pool === 0n) {
        el.leapStatus.textContent = `It's leap day, but the reserve is empty, so there's no ${leap.year} jubilee. Your Wednesdays carry over to the next one.`;
      } else {
        el.leapStatus.textContent = `★ It's leap day! Sign up for the ${leap.year} jubilee. ★ Pool: ${reserve}${signups}. Each wallet gets up to 5 $MMMMM per Wednesday it minted. Signup closes in ${countdown(closesAt - t)}.`;
      }
    } else {
      const next = nextLeapWindow(t);
      if (next.opensAt >= programEnd) {
        el.leapStatus.textContent = "The jubilees are over. Thanks for 73 years of hump days!";
      } else {
        const days = Math.ceil((next.opensAt - t) / 86400);
        // Right after a jubilee, the contract reports that year's finished pool, not the next one's.
        const jubileeThisYear = leap.lastYear === new Date(t * 1000).getUTCFullYear();
        const reserveText = jubileeThisYear ? "Unclaimed weekly tokens build up the next reserve." : `Reserve so far: ${reserve}.`;
        el.leapStatus.textContent = `Next jubilee: Feb 29, ${next.year}. Signup opens ${localDate(next.opensAt)} your time (Feb 28 10:00 UTC), in ${days} day${days === 1 ? "" : "s"}. ${reserveText}`;
      }
    }

    if (state.account && leap.weight !== null) {
      if (signedUp) {
        el.leapYou.textContent = `You're signed up for ${leap.year} with ${signedUp.weight} Wednesdays ✔`;
      } else {
        const need = leap.weight >= LEAP_LOYALTY_MIN ? "enough to sign up ✔" : `${LEAP_LOYALTY_MIN} needed to sign up`;
        el.leapYou.textContent = `Your Wednesday mints since your last jubilee: ${leap.weight} (${need})`;
      }
    } else {
      el.leapYou.textContent = "";
    }

    // The sign-up button only exists while signup is open.
    el.leapBtn.hidden = !leap.open;
    el.leapBtn.textContent = signedUp ? "SIGNED UP ✔" : `SIGN UP FOR THE ${leap.year ?? ""} JUBILEE`;
    const blocked = signedUp || state.paused || (!leap.event?.snapshotted && leap.pool === 0n) || (leap.weight !== null && leap.weight < LEAP_LOYALTY_MIN);
    if (!state.busy) el.leapBtn.disabled = Boolean(blocked);

    // Rebuild the claim rows only when something in them changes, so a click on a claim
    // button is never lost to the once-a-second redraw.
    const key = [state.busy, state.paused, ...leap.claims.map((c) => `${c.year}:${c.released}:${c.releasable}:${c.share}:${t < c.closesAt}`)].join("|");
    if (key !== renderedClaimsKey) {
      renderedClaimsKey = key;
      el.leapClaims.replaceChildren(...leap.claims.map((c) => renderClaim(c, t)));
    }
  }
  let renderedClaimsKey = null;

  function renderClaim(c, t) {
    const row = document.createElement("div");
    row.className = "leap-claim";
    const text = document.createElement("p");
    if (t < c.closesAt) {
      text.textContent = `${c.year} jubilee: ${c.weight} Wednesdays. Your share so far: ~${fmtToken(c.share)} $MMMMM. It's final when signup closes, then unlocks over 52 weeks.`;
    } else {
      const unlocked = c.released + c.releasable;
      const done = t >= c.closesAt + LEAP_STREAM;
      text.textContent = `${c.year} jubilee: ${fmtToken(unlocked)} of ${fmtToken(c.share)} $MMMMM unlocked${done ? "" : `, fully unlocked ${localDate(c.closesAt + LEAP_STREAM)}`}. Claimed: ${fmtToken(c.released)}.`;
    }
    row.append(text);
    if (c.releasable > 0n) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn95 claim-btn";
      btn.textContent = `CLAIM ${fmtToken(c.releasable)}`;
      btn.disabled = state.busy || state.paused;
      btn.addEventListener("click", () => claimLeap(c.year));
      row.append(btn);
    }
    return row;
  }

  /** Runs one leap transaction from the connected wallet; `send` gets the wallet-signed contract. */
  async function leapAction(prepare, send, success) {
    if (state.busy) return;
    state.busy = true;
    el.leapBtn.disabled = true;
    el.mintBtn.disabled = true;
    try {
      setLeapMsg("Connecting your wallet...");
      await connectWallet();
      await refresh();
      await refreshLeap();
      if (state.rpcDown) throw new UserError("Can't reach the blockchain right now. Please try again in a minute.");
      if (state.paused) throw new UserError("The jubilee is paused right now.");
      prepare();

      setLeapMsg("Confirm in your wallet...");
      const token = await walletContract();
      const tx = await send(token);
      setLeapMsg("Waiting for the block... ", "", [link(`${cfg.explorerUrl}/tx/${tx.hash}`, "View transaction")]);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new UserError("The transaction failed.");
      setLeapMsg(success, "ok", [link(`${cfg.explorerUrl}/tx/${tx.hash}`, "Receipt")]);
      await Promise.all([refresh(), refreshLeap()]);
    } catch (error) {
      setLeapMsg(explainError(error), "error");
    } finally {
      state.busy = false;
      el.mintBtn.disabled = false;
      renderLeap();
    }
  }

  function signUpForLeap() {
    return leapAction(
      () => {
        const leap = state.leap;
        if (!leap.open) throw new UserError(REVERT_MESSAGES.LeapWindowClosed);
        if (leap.claims.some((c) => c.year === leap.year)) throw new UserError(REVERT_MESSAGES.AlreadyRegistered);
        if (leap.weight < LEAP_LOYALTY_MIN) {
          throw new UserError(`You need at least 10 Wednesday mints since your last jubilee to sign up. You have ${leap.weight}.`);
        }
        if (!leap.event.snapshotted && leap.pool === 0n) throw new UserError(REVERT_MESSAGES.EmptyLeapPool);
      },
      (token) => token.registerForLeap(),
      "You're signed up for the jubilee! Your share unlocks over 52 weeks once signup closes. ",
    );
  }

  function claimLeap(year) {
    return leapAction(
      () => {
        const c = state.leap.claims.find((x) => x.year === year);
        if (!c || c.releasable === 0n) throw new UserError(REVERT_MESSAGES.NothingToRelease);
      },
      (token) => token.releaseLeap(year),
      "Claimed! The unlocked $MMMMM is in your wallet. ",
    );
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
  el.leapBtn.addEventListener("click", signUpForLeap);
  setupNewsletter();

  if (window.ethereum) {
    window.ethereum
      .request({ method: "eth_accounts" })
      .then((accounts) => {
        if (accounts && accounts[0]) {
          state.account = ethers.getAddress(accounts[0]);
          refresh().then(refreshLeap);
        }
      })
      .catch(() => {});
    window.ethereum.on?.("accountsChanged", (accounts) => {
      state.account = accounts && accounts[0] ? ethers.getAddress(accounts[0]) : null;
      state.canMint = null;
      state.balance = null;
      state.leap.weight = null;
      state.leap.claims = [];
      refresh().then(refreshLeap);
    });
  }

  renderWallet();
  refresh().then(refreshLeap);
  setInterval(refresh, REFRESH_MS);
  setInterval(refreshLeap, LEAP_REFRESH_MS);
  setInterval(() => {
    renderLcd();
    renderLeap();
  }, 1000);
})();
