import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.connect();

const WEEK = 7 * 24 * 3600;
const WINDOW = 50 * 3600;
const ONE = 10n ** 18n;
const WEEKLY_CAP = 555n * ONE;
const OWNER_ALLOCATION = 555_555n * 10n ** 15n;
const LEAP_POOL_CAP = 28_860n * ONE;
const STREAM = 52 * WEEK;

const TYPES = {
  MintAuthorization: [
    { name: "account", type: "address" },
    { name: "week", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

const VESTING_ABI = [
  "function owner() view returns (address)",
  "function start() view returns (uint256)",
  "function duration() view returns (uint256)",
  "function releasable(address token) view returns (uint256)",
  "function release(address token)",
  "function pendingOwner() view returns (address)",
  "function transferOwnership(address newOwner)",
  "function acceptOwnership()",
  "function renounceOwnership()",
];

const iso = (s: string) => Math.floor(Date.parse(s) / 1000);

async function now(): Promise<number> {
  return Number((await ethers.provider.getBlock("latest"))!.timestamp);
}

async function setTime(ts: number) {
  await ethers.provider.send("evm_setNextBlockTimestamp", [ts]);
  await ethers.provider.send("evm_mine", []);
}

async function setNextTime(ts: number) {
  await ethers.provider.send("evm_setNextBlockTimestamp", [ts]);
}

describe("MikeMikeMikeMikeMikesTokenV2", function () {
  let owner: any, relayer: any, alice: any, bob: any, carol: any, beneficiary: any;
  const signerWallet = ethers.Wallet.createRandom();

  before(async () => {
    [owner, relayer, alice, bob, carol, beneficiary] = await ethers.getSigners();
  });

  async function deploy() {
    const token: any = await ethers.deployContract("MikeMikeMikeMikeMikesTokenV2", [
      owner.address,
      signerWallet.address,
      beneficiary.address,
    ]);
    const start = Number(await token.PROGRAM_START());
    return { token, start };
  }

  async function sign(token: any, account: string, week: bigint | number, deadline: number, wallet: any = signerWallet) {
    const domain = {
      name: "MikeMikeMikeMikeMikesToken",
      version: "2",
      chainId: (await ethers.provider.getNetwork()).chainId,
      verifyingContract: await token.getAddress(),
    };
    return wallet.signTypedData(domain, TYPES, { account, week, deadline });
  }

  async function mintFor(token: any, account: string, opts: { wallet?: any; deadline?: number; submitter?: any } = {}) {
    const [, week] = await token.currentWeek();
    const deadline = opts.deadline ?? (await now()) + 3600;
    const sig = await sign(token, account, week, deadline, opts.wallet);
    return token.connect(opts.submitter ?? relayer).mint(account, deadline, sig);
  }

  async function gotoWeek(start: number, week: number, offset = 60) {
    await setTime(start + week * WEEK + offset);
  }

  async function expectInvariants(token: any) {
    const opened = await token.windowsOpened();
    const minted = await token.totalMinted();
    expect(minted).to.be.lte(OWNER_ALLOCATION + WEEKLY_CAP * opened);
    expect(minted).to.be.lte(await token.MAX_SUPPLY());
    expect((await token.totalWeeklyMinted()) + (await token.leapPoolsAllocated())).to.be.lte(WEEKLY_CAP * opened);
    expect(await token.totalSupply()).to.be.lte(minted);
  }

  // ===================== Deployment =====================
  describe("Deployment", function () {
    it("sets metadata, max supply and version", async function () {
      const { token } = await deploy();
      expect(await token.name()).to.equal("MikeMikeMikeMikeMikesToken");
      expect(await token.symbol()).to.equal("MMMMM");
      expect(await token.decimals()).to.equal(18n);
      expect(await token.MAX_SUPPLY()).to.equal(OWNER_ALLOCATION + WEEKLY_CAP * 3796n);
      expect(await token.MAX_SUPPLY()).to.equal(2_107_335_555n * 10n ** 15n);
      expect(await token.version()).to.equal("2.1.0");
      expect(await token.owner()).to.equal(owner.address);
      expect(await token.mintSigner()).to.equal(signerWallet.address);
      await expect(token.deploymentTransaction())
        .to.emit(token, "MintSignerUpdated")
        .withArgs(ethers.ZeroAddress, signerWallet.address);
    });

    it("mints the owner allocation into a vesting wallet, not to the owner", async function () {
      const deployTime = (await now()) + 1;
      await setNextTime(deployTime);
      const { token } = await deploy();
      const vesting: any = new ethers.Contract(await token.ownerVesting(), VESTING_ABI, owner);

      expect(await token.balanceOf(await token.ownerVesting())).to.equal(OWNER_ALLOCATION);
      expect(await token.balanceOf(owner.address)).to.equal(0n);
      expect(await token.totalSupply()).to.equal(OWNER_ALLOCATION);
      expect(await vesting.owner()).to.equal(beneficiary.address);
      expect(await vesting.start()).to.equal(BigInt(deployTime + 182 * 86400));
      expect(await vesting.duration()).to.equal(BigInt(730 * 86400));
    });

    it("vests nothing before the cliff, then linearly over 24 months", async function () {
      const { token } = await deploy();
      const vesting: any = new ethers.Contract(await token.ownerVesting(), VESTING_ABI, owner);
      const vStart = Number(await vesting.start());

      await setTime(vStart - 60);
      expect(await vesting.releasable(token.target)).to.equal(0n);

      await setNextTime(vStart + 365 * 86400);
      await vesting.release(token.target);
      expect(await token.balanceOf(beneficiary.address)).to.equal(OWNER_ALLOCATION / 2n);

      await setTime(vStart + 730 * 86400);
      await vesting.release(token.target);
      expect(await token.balanceOf(beneficiary.address)).to.equal(OWNER_ALLOCATION);
    });

    it("protects the vesting beneficiary: no renounce, two-step transfer", async function () {
      const { token } = await deploy();
      const vestingAddr = await token.ownerVesting();
      const vesting: any = new ethers.Contract(vestingAddr, VESTING_ABI, beneficiary);
      const errors = await ethers.getContractAt("OwnerVesting", vestingAddr);

      await expect(vesting.renounceOwnership()).to.be.revertedWithCustomError(errors, "RenounceDisabled");

      await vesting.transferOwnership(carol.address);
      expect(await vesting.owner()).to.equal(beneficiary.address); // not yet
      expect(await vesting.pendingOwner()).to.equal(carol.address);
      await vesting.connect(carol).acceptOwnership();
      expect(await vesting.owner()).to.equal(carol.address);

      await setTime(Number(await vesting.start()) + 86400);
      await vesting.release(token.target);
      expect(await token.balanceOf(carol.address)).to.be.gt(0n);
      expect(await token.balanceOf(beneficiary.address)).to.equal(0n);
    });

    it("starts the program at the next Tuesday 10:00 UTC window", async function () {
      const deployTime = (await now()) + 1;
      await setNextTime(deployTime);
      const { start } = await deploy();
      const d = new Date(start * 1000);
      expect(start).to.be.gte(deployTime);
      expect(start - deployTime).to.be.lt(WEEK);
      expect(d.getUTCDay()).to.equal(2);
      expect(d.getUTCHours()).to.equal(10);
      expect(d.getUTCMinutes()).to.equal(0);
    });

    it("rejects a zero signer or beneficiary", async function () {
      const factory = await ethers.getContractFactory("MikeMikeMikeMikeMikesTokenV2");
      await expect(
        ethers.deployContract("MikeMikeMikeMikeMikesTokenV2", [owner.address, ethers.ZeroAddress, beneficiary.address])
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
      await expect(
        ethers.deployContract("MikeMikeMikeMikeMikesTokenV2", [owner.address, signerWallet.address, ethers.ZeroAddress])
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });
  });

  // ===================== Weekly mint =====================
  describe("Weekly mint", function () {
    it("is closed before the program starts", async function () {
      const { token } = await deploy();
      const [open] = await token.currentWeek();
      expect(open).to.equal(false);
      expect(await token.windowsOpened()).to.equal(0n);
      expect(await token.windowsClosed()).to.equal(0n);
      await expect(mintFor(token, alice.address)).to.be.revertedWithCustomError(token, "MintWindowClosed");
    });

    it("mints one token with a valid authorization", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      expect(await token.canMint(alice.address)).to.equal(true);

      await expect(mintFor(token, alice.address)).to.emit(token, "WeeklyMint").withArgs(alice.address, 0n);
      expect(await token.balanceOf(alice.address)).to.equal(ONE);
      expect(await token.mintCount(alice.address)).to.equal(1n);
      expect(await token.weekMinted(0)).to.equal(ONE);
      expect(await token.weeklyRemaining()).to.equal(WEEKLY_CAP - ONE);
      expect(await token.canMint(alice.address)).to.equal(false);
    });

    it("lets anyone relay a mint, but tokens always go to the authorized account", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      await mintFor(token, alice.address, { submitter: carol });
      expect(await token.balanceOf(alice.address)).to.equal(ONE);
      expect(await token.balanceOf(carol.address)).to.equal(0n);
    });

    it("rejects a second mint in the same week, including on a different day of the window", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0, 60); // Tuesday
      await mintFor(token, alice.address);
      await gotoWeek(start, 0, 40 * 3600); // Thursday
      await expect(mintFor(token, alice.address)).to.be.revertedWithCustomError(token, "AlreadyMintedThisWeek");
    });

    it("allows the same account to mint again the following week", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      await mintFor(token, alice.address);
      await gotoWeek(start, 1);
      await mintFor(token, alice.address);
      expect(await token.balanceOf(alice.address)).to.equal(2n * ONE);
      expect(await token.mintCount(alice.address)).to.equal(2n);
    });

    it("opens exactly at Tue 10:00 UTC and closes exactly at Thu 12:00 UTC", async function () {
      const { token, start } = await deploy();
      await setTime(start - 1);
      expect((await token.currentWeek())[0]).to.equal(false);
      await setTime(start);
      expect((await token.currentWeek())[0]).to.equal(true);
      await setTime(start + WINDOW - 1);
      expect((await token.currentWeek())[0]).to.equal(true);
      await setTime(start + WINDOW);
      expect((await token.currentWeek())[0]).to.equal(false);
      const close = new Date((start + WINDOW) * 1000);
      expect(close.getUTCDay()).to.equal(4);
      expect(close.getUTCHours()).to.equal(12);
    });

    it("rejects an expired authorization", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      const deadline = (await now()) - 1;
      await expect(mintFor(token, alice.address, { deadline })).to.be.revertedWithCustomError(token, "AuthorizationExpired");
    });

    it("accepts an authorization in the exact second of its deadline", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      const deadline = (await now()) + 10;
      const sig = await sign(token, alice.address, 0n, deadline);
      await setNextTime(deadline);
      await token.connect(relayer).mint(alice.address, deadline, sig);
      expect(await token.balanceOf(alice.address)).to.equal(ONE);
    });

    it("rejects authorizations from the wrong signer", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      await expect(
        mintFor(token, alice.address, { wallet: ethers.Wallet.createRandom() })
      ).to.be.revertedWithCustomError(token, "InvalidAuthorization");
    });

    it("rejects a malformed signature", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      await expect(token.mint(alice.address, (await now()) + 3600, "0x1234")).to.be.revertedWithCustomError(
        token,
        "InvalidAuthorization"
      );
    });

    it("enforces the 555-token weekly cap", async function () {
      this.timeout(300_000);
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      const deadline = start + WINDOW - 1;
      for (let i = 0; i < 555; i++) {
        const account = ethers.Wallet.createRandom().address;
        const sig = await sign(token, account, 0n, deadline);
        await token.connect(relayer).mint(account, deadline, sig);
      }
      expect(await token.weekMinted(0)).to.equal(WEEKLY_CAP);
      expect(await token.weeklyRemaining()).to.equal(0n);
      expect(await token.canMint(alice.address)).to.equal(false);
      await expect(mintFor(token, alice.address)).to.be.revertedWithCustomError(token, "WeeklyCapReached");
      await expectInvariants(token);
    });

    it("pausing blocks minting immediately but never transfers or burns", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      await mintFor(token, alice.address);

      await token.pause();
      expect(await token.canMint(bob.address)).to.equal(false);
      await expect(mintFor(token, bob.address)).to.be.revertedWithCustomError(token, "EnforcedPause");
      await token.connect(alice).transfer(bob.address, ONE / 2n);
      await token.connect(bob).burn(ONE / 4n);
      expect(await token.balanceOf(bob.address)).to.equal(ONE / 4n);

      await token.unpause();
      await mintFor(token, bob.address);
      expect(await token.balanceOf(bob.address)).to.equal(ONE / 4n + ONE);
    });

    it("counts burned tokens as permanently minted", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      await mintFor(token, alice.address);
      const before = await token.totalMinted();
      await token.connect(alice).burn(ONE);
      expect(await token.totalMinted()).to.equal(before);
      expect(await token.totalSupply()).to.equal(OWNER_ALLOCATION);
    });
  });

  // ===================== Red team =====================
  describe("Red team: bot attacks must fail", function () {
    it("a bot cannot mint for fresh addresses without the server's signature", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      const attacker = ethers.Wallet.createRandom();
      for (let i = 0; i < 20; i++) {
        const account = ethers.Wallet.createRandom().address;
        const deadline = (await now()) + 3600;
        const forged = await sign(token, account, 0n, deadline, attacker);
        await expect(token.connect(carol).mint(account, deadline, forged)).to.be.revertedWithCustomError(
          token,
          "InvalidAuthorization"
        );
      }
      expect(await token.totalWeeklyMinted()).to.equal(0n);
    });

    it("one account's authorization cannot be reused for another address", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      const deadline = (await now()) + 3600;
      const sig = await sign(token, alice.address, 0n, deadline);
      await expect(token.connect(carol).mint(carol.address, deadline, sig)).to.be.revertedWithCustomError(
        token,
        "InvalidAuthorization"
      );
    });

    it("an authorization cannot be replayed in a later week", async function () {
      const { token, start } = await deploy();
      await gotoWeek(start, 0);
      const deadline = start + 2 * WEEK;
      const sig = await sign(token, alice.address, 0n, deadline);
      await token.mint(alice.address, deadline, sig);
      await gotoWeek(start, 1);
      await expect(token.mint(alice.address, deadline, sig)).to.be.revertedWithCustomError(token, "InvalidAuthorization");
    });

    it("an authorization for one deployment is useless on another", async function () {
      const a = await deploy();
      const b = await deploy();
      await gotoWeek(b.start, 0);
      const deadline = (await now()) + 3600;
      const sigForA = await sign(a.token, alice.address, 0n, deadline);
      await expect(b.token.mint(alice.address, deadline, sigForA)).to.be.revertedWithCustomError(
        b.token,
        "InvalidAuthorization"
      );
    });

    it("smart-contract wallets can still mint when authorized", async function () {
      const { token, start } = await deploy();
      const wallet = await ethers.deployContract("MintCaller");
      await gotoWeek(start, 0);
      await mintFor(token, await wallet.getAddress());
      expect(await token.balanceOf(await wallet.getAddress())).to.equal(ONE);
    });
  });

  // ===================== Admin =====================
  describe("Owner controls", function () {
    it("rotating the signer invalidates the old key immediately", async function () {
      const { token, start } = await deploy();
      const newSigner = ethers.Wallet.createRandom();
      await expect(token.setMintSigner(newSigner.address))
        .to.emit(token, "MintSignerUpdated")
        .withArgs(signerWallet.address, newSigner.address);
      await gotoWeek(start, 0);
      await expect(mintFor(token, alice.address)).to.be.revertedWithCustomError(token, "InvalidAuthorization");
      await mintFor(token, alice.address, { wallet: newSigner });
      expect(await token.balanceOf(alice.address)).to.equal(ONE);
    });

    it("restricts owner functions and rejects a zero signer", async function () {
      const { token } = await deploy();
      await expect(token.connect(alice).setMintSigner(alice.address)).to.be.revertedWithCustomError(
        token,
        "OwnableUnauthorizedAccount"
      );
      await expect(token.connect(alice).pause()).to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount");
      await expect(token.setMintSigner(ethers.ZeroAddress)).to.be.revertedWithCustomError(token, "ZeroAddress");
    });

    it("cannot renounce ownership", async function () {
      const { token } = await deploy();
      await expect(token.renounceOwnership()).to.be.revertedWithCustomError(token, "RenounceDisabled");
      expect(await token.owner()).to.equal(owner.address);
    });

    it("transfers ownership in two steps", async function () {
      const { token } = await deploy();
      await token.transferOwnership(bob.address);
      expect(await token.owner()).to.equal(owner.address);
      await token.connect(bob).acceptOwnership();
      expect(await token.owner()).to.equal(bob.address);
    });

    it("recovers tokens sent by mistake, including MMMMM", async function () {
      const { token, start } = await deploy();
      const other: any = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await other.ownerMint();
      await other.transfer(token.target, 10n * ONE);

      await expect(token.recoverToken(other.target, owner.address, 10n * ONE))
        .to.emit(token, "TokenRecovered")
        .withArgs(other.target, owner.address, 10n * ONE);
      expect(await other.balanceOf(token.target)).to.equal(0n);

      await gotoWeek(start, 0);
      await mintFor(token, alice.address);
      await token.connect(alice).transfer(token.target, ONE);
      await token.recoverToken(token.target, alice.address, ONE);
      expect(await token.balanceOf(alice.address)).to.equal(ONE);
      expect(await token.balanceOf(token.target)).to.equal(0n);

      await expect(token.recoverToken(other.target, ethers.ZeroAddress, 1n)).to.be.revertedWithCustomError(
        token,
        "ZeroAddress"
      );
      await expect(token.recoverToken(other.target, owner.address, 0n)).to.be.revertedWithCustomError(
        token,
        "InvalidAmount"
      );
      await expect(token.connect(alice).recoverToken(other.target, alice.address, 1n)).to.be.revertedWithCustomError(
        token,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  // ===================== Leap jubilee (absolute dates from here on) =====================
  describe("Leap jubilee", function () {
    it("runs a full cycle: loyalty, snapshot, pro-rata split, 52-week stream", async function () {
      this.timeout(120_000);
      await setTime(iso("2031-10-01T00:00:00Z"));
      const { token, start } = await deploy();

      for (let w = 0; w < 20; w++) {
        await gotoWeek(start, w);
        await mintFor(token, alice.address);
        if (w < 10) await mintFor(token, bob.address);
        if (w < 5) await mintFor(token, carol.address);
      }
      expect(await token.loyaltyWeight(alice.address)).to.equal(20n);

      await setTime(iso("2032-02-28T09:59:00Z"));
      expect((await token.currentLeapWindow())[0]).to.equal(false);
      await expect(token.connect(alice).registerForLeap()).to.be.revertedWithCustomError(token, "LeapWindowClosed");

      await setTime(iso("2032-02-28T12:00:00Z"));
      const [open, year] = await token.currentLeapWindow();
      expect(open).to.equal(true);
      expect(year).to.equal(2032n);

      const closed = await token.windowsClosed();
      const unclaimed = closed * WEEKLY_CAP - (await token.totalWeeklyMinted());
      const expectedPool = unclaimed < LEAP_POOL_CAP ? unclaimed : LEAP_POOL_CAP;
      expect(await token.currentLeapPool()).to.equal(expectedPool);
      const first = token.connect(alice).registerForLeap();
      await expect(first).to.emit(token, "LeapPoolSnapshotted").withArgs(2032n, expectedPool);
      await expect(first).not.to.emit(token, "LeapPoolFinalized"); // there is no earlier leap to finalize
      expect(await token.currentLeapPool()).to.equal(expectedPool);

      // Later registrants join the existing snapshot; they never re-snapshot or finalize it.
      const second = token.connect(bob).registerForLeap();
      await expect(second).to.emit(token, "LeapRegistered").withArgs(bob.address, 2032n, 10n);
      await expect(second).not.to.emit(token, "LeapPoolSnapshotted");
      expect((await token.leapEvents(2032)).finalized).to.equal(false);
      expect((await token.leapEvents(2032)).pool).to.equal(expectedPool);
      await expect(token.connect(carol).registerForLeap()).to.be.revertedWithCustomError(token, "InsufficientLoyalty");
      await expect(token.connect(alice).registerForLeap()).to.be.revertedWithCustomError(token, "AlreadyRegistered");
      expect(await token.loyaltyWeight(alice.address)).to.equal(0n);

      const e = await token.leapEvents(2032);
      const pool = e.pool;
      expect(e.totalWeight).to.equal(30n);
      await expectInvariants(token);

      // Nothing before the window closes.
      expect(await token.leapReleasable(alice.address, 2032)).to.equal(0n);
      await expect(token.connect(alice).releaseLeap(2032)).to.be.revertedWithCustomError(token, "NothingToRelease");

      const closesAt = Number(e.closesAt);
      expect(closesAt).to.equal(iso("2032-03-01T12:00:00Z"));
      await setTime(closesAt);
      expect((await token.currentLeapWindow())[0]).to.equal(false);
      expect(await token.leapReleasable(carol.address, 2032)).to.equal(0n);
      await expect(token.connect(carol).releaseLeap(2032)).to.be.revertedWithCustomError(token, "NothingToRelease");

      // Capped at 5 tokens per Wednesday: 30 registered Wednesdays -> at most 150 tokens.
      const effective = pool < 150n * ONE ? pool : 150n * ONE;
      const aliceShare = (effective * 20n) / 30n;
      const bobShare = (effective * 10n) / 30n;
      expect(aliceShare).to.equal(100n * ONE);
      expect(bobShare).to.equal(50n * ONE);

      // Halfway through the stream.
      await setNextTime(closesAt + STREAM / 2);
      await expect(token.connect(alice).releaseLeap(2032))
        .to.emit(token, "LeapReleased")
        .withArgs(alice.address, 2032n, aliceShare / 2n);
      expect(await token.balanceOf(alice.address)).to.equal(20n * ONE + aliceShare / 2n);

      // Fully streamed.
      await setNextTime(closesAt + STREAM + 1);
      await token.connect(alice).releaseLeap(2032);
      await token.connect(bob).releaseLeap(2032);
      expect(await token.balanceOf(alice.address)).to.equal(20n * ONE + aliceShare);
      expect(await token.balanceOf(bob.address)).to.equal(10n * ONE + bobShare);
      expect(aliceShare + bobShare).to.be.lte(pool);
      await expect(token.connect(alice).releaseLeap(2032)).to.be.revertedWithCustomError(token, "NothingToRelease");
      await expectInvariants(token);

      // Non-leap years never open a window.
      await setTime(iso("2034-02-28T12:00:00Z"));
      expect((await token.currentLeapWindow())[0]).to.equal(false);
    });

    it("caps each pool at one year of issuance and returns unused budget to the next leap", async function () {
      this.timeout(120_000);
      await setTime(iso("2035-01-01T00:00:00Z"));
      const { token, start } = await deploy();

      for (let w = 0; w < 10; w++) {
        await gotoWeek(start, w);
        await mintFor(token, alice.address);
      }
      await setTime(iso("2036-02-28T13:00:00Z"));
      await token.connect(alice).registerForLeap();
      expect((await token.leapEvents(2036)).pool).to.equal(LEAP_POOL_CAP);

      const startWeek2 = Math.ceil((iso("2039-10-01T00:00:00Z") - start) / WEEK);
      for (let w = startWeek2; w < startWeek2 + 10; w++) {
        await gotoWeek(start, w);
        await mintFor(token, alice.address);
      }
      // 2036: alice is the only registrant with 10 Wednesdays, so the cap applies
      // even before finalization: 50 tokens, not the 28,860 snapshot.
      expect(await token.leapReleasable(alice.address, 2036)).to.equal(50n * ONE);

      await setTime(iso("2040-02-28T12:00:00Z")); // Tuesday: a weekly window is open too
      await expect(token.connect(alice).registerForLeap())
        .to.emit(token, "LeapPoolFinalized")
        .withArgs(2036n, 50n * ONE, LEAP_POOL_CAP - 50n * ONE);
      const prev = await token.leapEvents(2036);
      expect(prev.pool).to.equal(50n * ONE);
      expect(prev.finalized).to.equal(true);
      expect((await token.leapEvents(2040)).pool).to.equal(LEAP_POOL_CAP);
      expect(await token.leapPoolsAllocated()).to.equal(50n * ONE + LEAP_POOL_CAP);

      await setTime(iso("2041-06-01T00:00:00Z"));
      await token.connect(alice).releaseLeap(2036);
      await token.connect(alice).releaseLeap(2040);
      expect(await token.totalLeapReleased()).to.equal(100n * ONE);
      await expectInvariants(token);
    });
  });

  // ===================== Program end (must stay last: jumps ~73 years) =====================
  describe("Program end", function () {
    it("stops all minting after 3,796 Wednesdays", async function () {
      await setTime(iso("2042-01-01T00:00:00Z"));
      const { token, start } = await deploy();

      await gotoWeek(start, 3795);
      const [open, week] = await token.currentWeek();
      expect(open).to.equal(true);
      expect(week).to.equal(3795n);
      await mintFor(token, alice.address);

      await setTime(Number(await token.programEnd()));
      expect((await token.currentWeek())[0]).to.equal(false);
      expect(await token.windowsOpened()).to.equal(3796n);
      expect(await token.windowsClosed()).to.equal(3796n);
      await expect(mintFor(token, bob.address)).to.be.revertedWithCustomError(token, "MintWindowClosed");

      const leapYear = new Date(Number(await token.programEnd()) * 1000).getUTCFullYear() + 4;
      const y = leapYear - (leapYear % 4);
      await setTime(iso(`${y}-02-28T12:00:00Z`));
      expect((await token.currentLeapWindow())[0]).to.equal(false);
      // Counters stay capped long after the program ends.
      expect(await token.windowsOpened()).to.equal(3796n);
      expect(await token.windowsClosed()).to.equal(3796n);
      await expectInvariants(token);
    });
  });
});
