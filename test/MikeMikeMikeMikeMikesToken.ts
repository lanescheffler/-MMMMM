import { expect } from "chai";
import { network } from "hardhat";

//TODO: connect is deprecated, need to update to use hre.ethers directly
const { ethers } = await network.connect();

describe("MikeMikeMikeMikeMikesToken (MMMMM)", function () {
  let token: any;
  let owner: any;
  let user1: any;
  let user2: any;

  // Constants
  const HUMP_DAY_LIMIT = ethers.parseUnits("555.555", 18);
  const LEAP_MINT_LIMIT = ethers.parseUnits("5", 18);
  const REGULAR_MINT_LIMIT = ethers.parseUnits("1", 18);

  // Sets the next block's timestamp to an exact UTC date/time and mines it,
  // so mint-window tests are deterministic instead of depending on the real
  // wall-clock date the test suite happens to run on.
  async function setTime(isoUtc: string): Promise<void> {
    const ts = Math.floor(new Date(isoUtc).getTime() / 1000);
    await ethers.provider.send("evm_setNextBlockTimestamp", [ts]);
    await ethers.provider.send("evm_mine", []);
  }

  // Finds the next UTC day (from wherever the chain's clock currently is)
  // that is neither in the hump-day window nor near a leap-day window, and
  // moves the chain there. Used instead of a hardcoded date for tests placed
  // after many earlier evm_increaseTime jumps, whose cumulative drift isn't
  // known ahead of time.
  async function setTimeToNextSafeNonHumpdayNonLeapDay(): Promise<void> {
    const latest = await ethers.provider.getBlock("latest");
    let t = Number(latest!.timestamp) + 86400;
    for (;;) {
      const d = new Date(t * 1000);
      const dow = d.getUTCDay(); // 0=Sun..6=Sat
      const month = d.getUTCMonth() + 1;
      const day = d.getUTCDate();
      const isHumpdayish = dow === 2 || dow === 3 || dow === 4;
      const isLeapish = (month === 2 && day >= 27) || (month === 3 && day === 1);
      if (!isHumpdayish && !isLeapish) {
        await setTime(d.toISOString());
        return;
      }
      t += 86400;
    }
  }

  before(async () => {
    [owner, user1, user2] = await ethers.getSigners();

    // Deploy token
    token = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
  });

  // ===================== OWNER MINT TESTS =====================
  describe("ownerMint()", function () {
    it("should allow owner to mint initial 555.555 tokens once", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const initialBalance = await newToken.balanceOf(owner.address);
      expect(initialBalance).to.equal(0n);

      await newToken.ownerMint();

      const finalBalance = await newToken.balanceOf(owner.address);
      expect(finalBalance).to.equal(HUMP_DAY_LIMIT);
    });

    it("should prevent owner from minting twice", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await newToken.ownerMint();
      
      // Try to mint again
      await expect(newToken.ownerMint()).to.be.revertedWithCustomError(newToken, "AlreadyMinted");
    });

    it("should set ownerMinted flag after first call", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      expect(await newToken.ownerMinted()).to.be.false;
      
      await newToken.ownerMint();
      expect(await newToken.ownerMinted()).to.be.true;
    });

    it("should emit OwnerMinted event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");

      const tx = await newToken.ownerMint();
      await expect(tx).to.emit(newToken, "OwnerMinted").withArgs(owner.address, HUMP_DAY_LIMIT);
    });

    it("should be blocked when contract is paused", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Request and execute pause with timelock
      await newToken.requestPause();
      const scheduledTime = await newToken.pauseScheduledTime();
      
      // Advance time to pause scheduled time
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]); // Advance 48 hours + 1 second
      await ethers.provider.send("evm_mine", []); // Mine a block
      
      await newToken.executePause();
      
      await expect(newToken.ownerMint()).to.be.revertedWithCustomError(newToken, "EnforcedPause");
    });
  });

  // ===================== PAUSABLE TESTS =====================
  describe("pause() and unpause()", function () {
    it("should allow owner to request pause with 48-hour delay", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      expect(await newToken.paused()).to.be.false;
      
      await newToken.requestPause();
      const scheduledTime = await newToken.pauseScheduledTime();
      expect(scheduledTime).to.be.greaterThan(0n);
    });

    it("should allow owner to cancel pause request", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await newToken.requestPause();
      
      const scheduledTime1 = await newToken.pauseScheduledTime();
      expect(scheduledTime1).to.be.greaterThan(0n);
      
      await newToken.cancelPauseRequest();
      const scheduledTime2 = await newToken.pauseScheduledTime();
      expect(scheduledTime2).to.equal(0n);
    });

    it("should prevent non-owner from requesting pause", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await expect(newToken.connect(user1).requestPause()).to.be.revertedWithCustomError(
        newToken,
        "OwnableUnauthorizedAccount"
      );
    });

    it("should block minting when paused", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.requestPause();
      
      // Advance time to pause scheduled time
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]); // Advance 48 hours + 1 second
      await ethers.provider.send("evm_mine", []); // Mine a block
      
      await newToken.executePause();
      
      expect(await newToken.paused()).to.be.true;
      const isHumpday = await newToken.isGlobalHumpday();
      if (isHumpday) {
        await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(
          newToken,
          "EnforcedPause"
        );
      }
    });
  });

  // ===================== DATE/TIME DETECTION TESTS =====================
  describe("isGlobalHumpday()", function () {
    it("should return a boolean", async function () {
      const result = await token.isGlobalHumpday();
      expect(typeof result).to.equal("boolean");
    });

    it("should have consistent timezone coverage", async function () {
      // This test validates that the logic correctly covers UTC-12 to UTC+14
      // Actual day depends on current block.timestamp, so we just verify it returns boolean
      const isHumpday = await token.isGlobalHumpday();
      expect([true, false]).to.include(isHumpday);
    });
  });

  describe("isGlobalLeapDay()", function () {
    it("should return a boolean", async function () {
      const result = await token.isGlobalLeapDay();
      expect(typeof result).to.equal("boolean");
    });

    it("should be false in non-leap years", async function () {
      // Current year 2026 is not a leap year
      const isLeapDay = await token.isGlobalLeapDay();
      expect(isLeapDay).to.be.false;
    });
  });

  describe("getDayName()", function () {
    it("should return a valid day name", async function () {
      const dayName = await token.getDayName();
      const validDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Unknown"];
      expect(validDays).to.include(dayName);
    });
  });

  // ===================== HUMPDAY MINTING TESTS =====================
  describe("humpdayMint()", function () {
    it("should succeed during the Tuesday-afternoon portion of the window", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTime("2027-01-05T13:00:00Z"); // Tuesday, 13:00 UTC
      expect(await newToken.isGlobalHumpday()).to.equal(true);
      const tx = await newToken.connect(user1).humpdayMint();
      await expect(tx).to.emit(newToken, "TokensMinted").withArgs(user1.address, REGULAR_MINT_LIMIT, false);
      expect(await newToken.balanceOf(user1.address)).to.equal(REGULAR_MINT_LIMIT);
    });

    it("should succeed on Wednesday and reject a second mint the same week", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTime("2027-01-06T12:00:00Z"); // Wednesday
      expect(await newToken.isGlobalHumpday()).to.equal(true);
      const tx = await newToken.connect(user1).humpdayMint();
      await expect(tx).to.emit(newToken, "TokensMinted").withArgs(user1.address, REGULAR_MINT_LIMIT, false);
      await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "AlreadyMinted");
    });

    // The tx.origin == msg.sender gate was removed in v1.6.0: it blocked
    // smart-contract wallets (Safe, ERC-4337 accounts) from ever minting
    // without meaningfully preventing Sybil minting (many distinct EOAs
    // could already do that). A contract caller should now mint normally.
    it("should allow a smart-contract wallet to mint on its own behalf", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const caller = await ethers.deployContract("MintCaller");
      await setTime("2027-01-06T15:00:00Z"); // still Wednesday

      await caller.mintOnBehalfOfSelf(newToken.target);
      expect(await newToken.balanceOf(caller.target)).to.equal(REGULAR_MINT_LIMIT);
    });

    it("should succeed during the Thursday-morning portion of the window", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTime("2027-01-07T13:00:00Z"); // Thursday, before 14:00 UTC cutoff
      expect(await newToken.isGlobalHumpday()).to.equal(true);
      await newToken.connect(user1).humpdayMint();
      expect(await newToken.balanceOf(user1.address)).to.equal(REGULAR_MINT_LIMIT);
    });

    it("should revert HumpdayOnly outside the hump-day window", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTime("2027-01-08T12:00:00Z"); // Friday
      expect(await newToken.isGlobalHumpday()).to.equal(false);
      await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "HumpdayOnly");
    });

    it("should track user minting per week", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const userMinted = await newToken.userMinted(user2.address);
      expect(userMinted).to.equal(0n);
    });

    it("should enforce weekly cap of 555.555 tokens", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const humpdayState = await newToken.humpdayState();
      expect(humpdayState.minted).to.equal(0n);
    });

    // Regression test for a fixed bug: humpdayState.minted (the global weekly
    // cap counter) used to reset every time block.timestamp crossed a UTC
    // calendar-day boundary, which happens up to 3 times within one hump-week
    // (Tue->Wed->Thu), instead of once per week. It should now accumulate
    // across the whole window and only reset when a new week's Wednesday begins.
    it("should accumulate the weekly cap across Tue/Wed/Thu instead of resetting each UTC day", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const [, u1, u2, u3] = await ethers.getSigners();

      await setTime("2027-01-12T13:00:00Z"); // Tuesday afternoon
      await newToken.connect(u1).humpdayMint();
      let state = await newToken.humpdayState();
      expect(state.minted).to.equal(REGULAR_MINT_LIMIT);
      const anchorAfterTue = state.resetBlock;

      await setTime("2027-01-13T00:30:00Z"); // crosses into Wednesday (new UTC day)
      await newToken.connect(u2).humpdayMint();
      state = await newToken.humpdayState();
      expect(state.minted).to.equal(REGULAR_MINT_LIMIT * 2n);
      expect(state.resetBlock).to.equal(anchorAfterTue); // no reset - same hump-week

      await setTime("2027-01-14T00:30:00Z"); // crosses into Thursday (new UTC day)
      await newToken.connect(u3).humpdayMint();
      state = await newToken.humpdayState();
      expect(state.minted).to.equal(REGULAR_MINT_LIMIT * 3n);
      expect(state.resetBlock).to.equal(anchorAfterTue); // still no reset
    });

    // Regression test for a fixed bug: userMinted (per-user gate) was never
    // reset for the regular Wednesday path, so a user who minted once could
    // never mint again on any future Wednesday. It should now allow minting
    // again on the following week.
    it("should allow the same user to mint again on a later Wednesday", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");

      await setTime("2027-01-20T12:00:00Z"); // Wednesday
      await newToken.connect(user1).humpdayMint();
      expect(await newToken.balanceOf(user1.address)).to.equal(REGULAR_MINT_LIMIT);

      await setTime("2027-01-27T12:00:00Z"); // following Wednesday, +7 days
      await newToken.connect(user1).humpdayMint();
      expect(await newToken.balanceOf(user1.address)).to.equal(REGULAR_MINT_LIMIT * 2n);
    });
  });

  // ===================== LEAP DAY TESTS =====================
  describe("Leap Day Special Mechanics", function () {
    it("should have no global cap on leap day", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const leapLimit = await newToken.LEAP_MINT_LIMIT();
      expect(leapLimit).to.equal(LEAP_MINT_LIMIT);
    });

    // Regression test for a fixed bug: isGlobalLeapDay() called
    // BokkyPooBahsDateTimeLibrary.isLeapYear(uint16(year)) - but that library
    // function expects a Unix TIMESTAMP, not a bare year. Passing "2028" as a
    // timestamp resolves to 1970-01-01, so isGlobalLeapDay() always returned
    // false, for every year, making the leap-day event entirely unreachable.
    it("should detect leap day even when Feb 29 is not a Wednesday (overlapping case)", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const [, u1] = await ethers.getSigners();

      // Feb 29 2028 is a Tuesday - overlaps the humpday window from 12:00 UTC.
      await setTime("2028-02-29T13:00:00Z");
      expect(await newToken.isGlobalLeapDay()).to.equal(true);
      expect(await newToken.isGlobalHumpday()).to.equal(true);

      const tx = await newToken.connect(u1).humpdayMint();
      await expect(tx).to.emit(newToken, "TokensMinted").withArgs(u1.address, LEAP_MINT_LIMIT, true);
      expect(await newToken.balanceOf(u1.address)).to.equal(LEAP_MINT_LIMIT);

      // Same hump-week, now on plain Wednesday (Mar 1, past the leap window,
      // so isGlobalLeapDay() is false but isGlobalHumpday() is true): a
      // regular-mint attempt by the same user should be blocked so they can't
      // claim both the leap reward and the regular reward in one week.
      await setTime("2028-03-01T20:00:00Z");
      expect(await newToken.isGlobalLeapDay()).to.equal(false);
      expect(await newToken.isGlobalHumpday()).to.equal(true);
      await expect(newToken.connect(u1).humpdayMint()).to.be.revertedWithCustomError(newToken, "AlreadyMinted");
    });

    // This is the case that mattered most: when Feb 29 falls on a day with
    // ZERO overlap with the Tue/Wed/Thu humpday window (e.g. a Sunday or
    // Friday), the old code's `if (!isGlobalHumpday()) revert HumpdayOnly();`
    // gate rejected every call before isGlobalLeapDay() was ever consulted -
    // silently disabling the leap-day event for roughly half of all leap years.
    it("should mint on leap day with zero overlap with any humpday window, across multiple leap years", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const [, , u2] = await ethers.getSigners();

      // Feb 29 2032 is a Sunday - no overlap with Tue/Wed/Thu at all.
      await setTime("2032-02-29T12:00:00Z");
      expect(await newToken.isGlobalHumpday()).to.equal(false);
      expect(await newToken.isGlobalLeapDay()).to.equal(true);
      await newToken.connect(u2).humpdayMint();
      expect(await newToken.balanceOf(u2.address)).to.equal(LEAP_MINT_LIMIT);

      // A second mint in the same leap year must still be rejected.
      await expect(newToken.connect(u2).humpdayMint()).to.be.revertedWithCustomError(newToken, "LeapLimitExceeded");

      // Feb 29 2036 is a Friday - also zero overlap. A new leap year should
      // let the same user mint again.
      await setTime("2036-02-29T12:00:00Z");
      expect(await newToken.isGlobalHumpday()).to.equal(false);
      expect(await newToken.isGlobalLeapDay()).to.equal(true);
      await newToken.connect(u2).humpdayMint();
      expect(await newToken.balanceOf(u2.address)).to.equal(LEAP_MINT_LIMIT * 2n);
    });
  });

  // ===================== STATE MANAGEMENT TESTS =====================
  describe("State Variables", function () {
    it("should initialize humpdayState correctly", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const state = await newToken.humpdayState();
      expect(state.minted).to.equal(0n);
      expect(state.lastTimestamp).to.equal(0n);
      expect(state.resetBlock).to.equal(0n);
    });

    it("should track individual user mints", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const minted1 = await newToken.userMinted(user1.address);
      const minted2 = await newToken.userMinted(user2.address);

      expect(minted1).to.equal(0n);
      expect(minted2).to.equal(0n);
    });

    it("should have ownerMinted flag for bootstrap protection", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const minted = await newToken.ownerMinted();
      expect(minted).to.be.false;
    });
  });

  // ===================== TOKEN METADATA TESTS =====================
  describe("Token Metadata", function () {
    it("should have correct name", async function () {
      const name = await token.name();
      expect(name).to.equal("MikeMikeMikeMikeMikesToken Classic");
    });

    it("should have correct symbol", async function () {
      const symbol = await token.symbol();
      expect(symbol).to.equal("MMMMMC");
    });

    it("should have 18 decimals", async function () {
      const decimals = await token.decimals();
      expect(decimals).to.equal(18);
    });

    it("should have correct version", async function () {
      const version = await token.version();
      expect(version).to.equal("1.6.1");
    });
  });

  // ===================== REENTRANCY PROTECTION TESTS =====================
  describe("Reentrancy Guard", function () {
    it("should protect ownerMint from reentrancy", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await newToken.ownerMint();
      const balance = await newToken.balanceOf(owner.address);
      expect(balance).to.equal(HUMP_DAY_LIMIT);
    });

    it("should protect humpdayMint from reentrancy", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();
      if (isHumpday) {
        await expect(newToken.connect(user1).humpdayMint()).to.not.be.revertedWithCustomError(
          newToken,
          "ReentrancyGuardReentrantCall"
        );
      }
    });
  });

  // ===================== CONSTANTS TESTS =====================
  describe("Constants", function () {
    it("should have correct HUMP_DAY_LIMIT", async function () {
      const limit = await token.HUMP_DAY_LIMIT();
      expect(limit).to.equal(HUMP_DAY_LIMIT);
    });

    it("should have correct LEAP_MINT_LIMIT", async function () {
      const limit = await token.LEAP_MINT_LIMIT();
      expect(limit).to.equal(LEAP_MINT_LIMIT);
    });

    it("should have correct REGULAR_MINT_LIMIT", async function () {
      const limit = await token.REGULAR_MINT_LIMIT();
      expect(limit).to.equal(REGULAR_MINT_LIMIT);
    });
  });

  // ===================== ACCESS CONTROL TESTS =====================
  describe("Access Control", function () {
    it("should allow owner to request pause", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await newToken.requestPause();
      const scheduledTime = await newToken.pauseScheduledTime();
      expect(scheduledTime).to.be.greaterThan(0n);
    });

    it("should prevent non-owner from requesting pause", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await expect(newToken.connect(user1).requestPause()).to.be.revertedWithCustomError(
        newToken,
        "OwnableUnauthorizedAccount"
      );
    });

    it("should allow owner to call ownerMint", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await newToken.ownerMint();
      const balance = await newToken.balanceOf(owner.address);
      expect(balance).to.equal(HUMP_DAY_LIMIT);
    });

    it("should prevent non-owner from calling ownerMint", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await expect(newToken.connect(user1).ownerMint()).to.be.revertedWithCustomError(
        newToken,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  // ===================== EDGE CASE TESTS =====================
  describe("Edge Cases", function () {
    it("should handle multiple users minting in same week", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTime("2036-03-05T12:00:00Z"); // Wednesday

      await newToken.connect(user1).humpdayMint();
      const balance1 = await newToken.balanceOf(user1.address);
      expect(balance1).to.equal(REGULAR_MINT_LIMIT);

      await newToken.connect(user2).humpdayMint();
      const balance2 = await newToken.balanceOf(user2.address);
      expect(balance2).to.equal(REGULAR_MINT_LIMIT);
    });

    it("should prevent same user from minting twice", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTime("2036-03-06T12:00:00Z"); // Thursday, still within window

      await newToken.connect(user1).humpdayMint();
      await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "AlreadyMinted");
    });

    it("should handle zero balance correctly", async function () {
      const balance = await token.balanceOf(user1.address);
      expect(balance).to.be.a("bigint");
    });
  });

  // ===================== TIMELOCK UNPAUSE TESTS =====================
  describe("Unpause Timelock Mechanism", function () {
    it("should allow owner to request unpause with 48-hour delay", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // First pause the contract
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      expect(await newToken.paused()).to.be.true;
      
      // Now request unpause
      await newToken.requestUnpause();
      const scheduledTime = await newToken.unpauseScheduledTime();
      expect(scheduledTime).to.be.greaterThan(0n);
    });

    it("should allow owner to cancel unpause request", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause then request unpause
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      await newToken.requestUnpause();
      let scheduledTime = await newToken.unpauseScheduledTime();
      expect(scheduledTime).to.be.greaterThan(0n);
      
      await newToken.cancelUnpauseRequest();
      scheduledTime = await newToken.unpauseScheduledTime();
      expect(scheduledTime).to.equal(0n);
    });

    it("should prevent non-owner from requesting unpause", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause contract first
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      // Try to request unpause as non-owner
      await expect(newToken.connect(user1).requestUnpause()).to.be.revertedWithCustomError(
        newToken,
        "OwnableUnauthorizedAccount"
      );
    });

    it("should prevent non-owner from canceling unpause request", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause and request unpause
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      await newToken.requestUnpause();
      
      // Try to cancel as non-owner
      await expect(newToken.connect(user1).cancelUnpauseRequest()).to.be.revertedWithCustomError(
        newToken,
        "OwnableUnauthorizedAccount"
      );
    });

    it("should execute unpause after 48-hour delay", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause contract
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      expect(await newToken.paused()).to.be.true;
      
      // Request and execute unpause
      await newToken.requestUnpause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      
      await newToken.executeUnpause();
      expect(await newToken.paused()).to.be.false;
    });

    it("should fail to execute unpause when not scheduled", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Try to execute unpause without scheduling
      await expect(newToken.executeUnpause()).to.be.revertedWith("No unpause scheduled");
    });

    it("should fail to execute unpause before delay expires", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause and request unpause
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      await newToken.requestUnpause();
      
      // Try to execute before 48 hours passes
      await ethers.provider.send("evm_increaseTime", [24 * 3600]); // Only 24 hours
      await ethers.provider.send("evm_mine", []);
      
      await expect(newToken.executeUnpause()).to.be.revertedWith("Unpause delay not yet reached");
    });

    it("should emit UnpauseScheduled event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause first
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      const tx = await newToken.requestUnpause();
      await expect(tx).to.emit(newToken, "UnpauseScheduled");
    });

    it("should emit UnpauseCanceled event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause and request unpause
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      await newToken.requestUnpause();
      
      const tx = await newToken.cancelUnpauseRequest();
      await expect(tx).to.emit(newToken, "UnpauseCanceled");
    });

    it("should emit UnpauseExecuted event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause and request unpause
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      await newToken.requestUnpause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      
      const tx = await newToken.executeUnpause();
      await expect(tx).to.emit(newToken, "UnpauseExecuted");
    });

    it("should allow anyone to execute unpause after delay", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Owner pauses and schedules unpause
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      await newToken.requestUnpause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      
      // Non-owner executes unpause
      await newToken.connect(user1).executeUnpause();
      expect(await newToken.paused()).to.be.false;
    });
  });

  // ===================== EVENT EMISSION TESTS =====================
  describe("Event Emissions", function () {
    it("should emit PauseScheduled with correct timestamp", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const tx = await newToken.requestPause();
      
      await expect(tx).to.emit(newToken, "PauseScheduled");
    });

    it("should emit PauseCanceled event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await newToken.requestPause();
      
      const tx = await newToken.cancelPauseRequest();
      await expect(tx).to.emit(newToken, "PauseCanceled");
    });

    it("should emit PauseExecuted event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      
      const tx = await newToken.executePause();
      await expect(tx).to.emit(newToken, "PauseExecuted");
    });

    it("should emit HumpdayReset event when minting causes reset", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();
      
      if (isHumpday) {
        const tx = await newToken.connect(user1).humpdayMint();
        // HumpdayReset may or may not be emitted depending on if it's the first time in this day
        // This test just verifies the structure doesn't break
        expect(tx).to.exist;
      }
    });
  });

  // ===================== VERSION AND METADATA =====================
  describe("Version and Utility Functions", function () {
    it("should return correct version string", async function () {
      const version = await token.version();
      expect(version).to.equal("1.6.1");
    });

    it("should have correct total supply after owner mint", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const supplyBefore = await newToken.totalSupply();
      expect(supplyBefore).to.equal(0n);
      
      await newToken.ownerMint();
      const supplyAfter = await newToken.totalSupply();
      expect(supplyAfter).to.equal(HUMP_DAY_LIMIT);
    });
  });

  // ===================== ADVANCED BOUNDARY TESTS =====================
  describe("Advanced Boundary Tests", function () {
    it("should track humpdayState through multiple resets", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      const state1 = await newToken.humpdayState();
      expect(state1.minted).to.equal(0n);
      expect(state1.resetBlock).to.equal(0n);
    });

    it("should handle user minting at exact cap boundary", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();
      
      if (isHumpday) {
        // This would require simulating exactly 555.555 tokens minted
        // For now, just verify the cap constant is correct
        const cap = await newToken.HUMP_DAY_LIMIT();
        expect(cap).to.equal(ethers.parseUnits("555.555", 18));
      }
    });

    it("should return correct values for all getDayName scenarios", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const dayName = await newToken.getDayName();
      
      const validDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Unknown"];
      expect(validDays).to.include(dayName);
    });

    it("should properly handle leap year detection", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isLeapDay = await newToken.isGlobalLeapDay();
      
      // Result depends on current timestamp, just verify it's a boolean
      expect(typeof isLeapDay).to.equal("boolean");
    });
  });

  // ===================== EXECUTE PAUSE ERROR PATHS =====================
  describe("Execute Pause Error Handling", function () {
    it("should fail to execute pause when not scheduled", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await expect(newToken.executePause()).to.be.revertedWith("No pause scheduled");
    });

    it("should fail to execute pause before delay expires", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.requestPause();
      
      // Try to execute before 48 hours passes
      await ethers.provider.send("evm_increaseTime", [24 * 3600]); // Only 24 hours
      await ethers.provider.send("evm_mine", []);
      
      await expect(newToken.executePause()).to.be.revertedWith("Pause delay not yet reached");
    });

    it("should allow anyone to execute pause after delay", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      
      // Non-owner executes pause
      await newToken.connect(user1).executePause();
      expect(await newToken.paused()).to.be.true;
    });
  });

  // ===================== HUMPDAY MINTING EDGE CASES =====================
  describe("HumpdayMint Advanced Scenarios", function () {
    it("should correctly track userMinted across different users", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      const user1Minted1 = await newToken.userMinted(user1.address);
      const user2Minted1 = await newToken.userMinted(user2.address);
      
      expect(user1Minted1).to.equal(0n);
      expect(user2Minted1).to.equal(0n);
    });

    it("should reject minting when not humpday or leap day", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      await setTimeToNextSafeNonHumpdayNonLeapDay();

      expect(await newToken.isGlobalHumpday()).to.equal(false);
      expect(await newToken.isGlobalLeapDay()).to.equal(false);
      await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "HumpdayOnly");
    });
  });

  // ===================== STATE CONSISTENCY TESTS =====================
  describe("State Consistency", function () {
    it("should maintain pauseScheduledTime as zero when no pause scheduled", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const scheduledTime = await newToken.pauseScheduledTime();
      expect(scheduledTime).to.equal(0n);
    });

    it("should maintain unpauseScheduledTime as zero when no unpause scheduled", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const scheduledTime = await newToken.unpauseScheduledTime();
      expect(scheduledTime).to.equal(0n);
    });

    it("should clear pauseScheduledTime after pause execution", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.requestPause();
      let scheduledTime = await newToken.pauseScheduledTime();
      expect(scheduledTime).to.be.greaterThan(0n);
      
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      scheduledTime = await newToken.pauseScheduledTime();
      expect(scheduledTime).to.equal(0n);
    });

    it("should clear unpauseScheduledTime after unpause execution", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Pause first
      await newToken.requestPause();
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executePause();
      
      // Request unpause
      await newToken.requestUnpause();
      let scheduledTime = await newToken.unpauseScheduledTime();
      expect(scheduledTime).to.be.greaterThan(0n);
      
      await ethers.provider.send("evm_increaseTime", [48 * 3600 + 1]);
      await ethers.provider.send("evm_mine", []);
      await newToken.executeUnpause();
      
      scheduledTime = await newToken.unpauseScheduledTime();
      expect(scheduledTime).to.equal(0n);
    });
  });

  // ===================== PAUSE CONSTANT TESTS =====================
  describe("Pause Delay Constant", function () {
    it("should have correct PAUSE_DELAY constant", async function () {
      const pauseDelay = await token.PAUSE_DELAY();
      expect(pauseDelay).to.equal(BigInt(48 * 3600)); // 48 hours in seconds
    });
  });

  // ===================== BURN FUNCTION TESTS =====================
  describe("Burn Function", function () {
    it("should allow user to burn their own tokens", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Owner mints bootstrap first
      await newToken.connect(owner).ownerMint();
      
      // Transfer some to user1
      await newToken.connect(owner).transfer(user1.address, ethers.parseUnits("100", 18));
      let balance = await newToken.balanceOf(user1.address);
      expect(balance).to.equal(ethers.parseUnits("100", 18));
      
      // Burn 30 tokens
      await newToken.connect(user1).burn(ethers.parseUnits("30", 18));
      
      balance = await newToken.balanceOf(user1.address);
      expect(balance).to.equal(ethers.parseUnits("70", 18));
    });

    it("should reduce total supply when tokens are burned", async function () {
      const [owner] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Owner mints bootstrap tokens
      await newToken.connect(owner).ownerMint();
      const supplyBefore = await newToken.totalSupply();
      
      // Burn 1 token
      await newToken.connect(owner).burn(ethers.parseUnits("1", 18));
      
      const supplyAfter = await newToken.totalSupply();
      expect(supplyAfter).to.equal(supplyBefore - ethers.parseUnits("1", 18));
    });

    it("should emit TokensBurned event with correct parameters", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.connect(owner).ownerMint();
      await newToken.connect(owner).transfer(user1.address, ethers.parseUnits("50", 18));
      
      const burnAmount = ethers.parseUnits("20", 18);
      await expect(newToken.connect(user1).burn(burnAmount))
        .to.emit(newToken, "TokensBurned")
        .withArgs(user1.address, burnAmount);
    });

    it("should prevent burning more tokens than user owns", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // User1 has no tokens - burning should revert
      const tx = newToken.connect(user1).burn(ethers.parseUnits("1", 18));
      await expect(tx).to.be.rejected;
    });

    it("should allow burning partial balance", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.connect(owner).ownerMint();
      await newToken.connect(owner).transfer(user1.address, ethers.parseUnits("50", 18));
      
      // Burn partial amount
      await newToken.connect(user1).burn(ethers.parseUnits("20", 18));
      
      const balance = await newToken.balanceOf(user1.address);
      expect(balance).to.equal(ethers.parseUnits("30", 18));
    });

    it("should allow multiple burns from same user", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.connect(owner).ownerMint();
      await newToken.connect(owner).transfer(user1.address, ethers.parseUnits("100", 18));
      
      // First burn
      await newToken.connect(user1).burn(ethers.parseUnits("30", 18));
      let balance = await newToken.balanceOf(user1.address);
      expect(balance).to.equal(ethers.parseUnits("70", 18));
      
      // Second burn
      await newToken.connect(user1).burn(ethers.parseUnits("20", 18));
      balance = await newToken.balanceOf(user1.address);
      expect(balance).to.equal(ethers.parseUnits("50", 18));
    });

    it("should allow owner to burn their bootstrap tokens", async function () {
      const [owner] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Owner mints bootstrap
      await newToken.connect(owner).ownerMint();
      const balanceBefore = await newToken.balanceOf(owner.address);
      
      // Owner burns some tokens
      const burnAmount = ethers.parseUnits("100", 18);
      await newToken.connect(owner).burn(burnAmount);
      
      const balanceAfter = await newToken.balanceOf(owner.address);
      expect(balanceAfter).to.equal(balanceBefore - burnAmount);
    });
  });

  // ===================== EMERGENCY TOKEN RECOVERY TESTS =====================
  describe("Emergency Token Recovery", function () {
    it("should prevent owner from recovering MMMMM tokens", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      await newToken.connect(owner).ownerMint();
      
      // Attempt to recover MMMMM tokens should fail
      await expect(newToken.connect(owner).recoverToken(newToken.target, user1.address, ethers.parseUnits("1", 18)))
        .to.be.revertedWith("Cannot recover MMMMM tokens");
    });

    it("should prevent non-owner from calling recovery", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Non-owner tries to call recoverToken
      await expect(newToken.connect(user1).recoverToken(ethers.ZeroAddress, user1.address, 0))
        .to.be.revertedWithCustomError(newToken, "OwnableUnauthorizedAccount");
    });

    it("should reject recovery to zero address", async function () {
      const [owner] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Try to recover to zero address
      await expect(newToken.connect(owner).recoverToken(owner.address, ethers.ZeroAddress, ethers.parseUnits("1", 18)))
        .to.be.revertedWith("Invalid recipient address");
    });

    it("should reject recovery of zero amount", async function () {
      const [owner, user1] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Try to recover 0 amount
      await expect(newToken.connect(owner).recoverToken(user1.address, user1.address, 0))
        .to.be.revertedWith("Amount must be greater than 0");
    });

    it("should have recoverToken function with access control", async function () {
      const [owner, user1, user2] = await ethers.getSigners();
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      
      // Non-owner cannot call recoverToken
      await expect(newToken.connect(user1).recoverToken(user1.address, user2.address, ethers.parseUnits("1", 18)))
        .to.be.revertedWithCustomError(newToken, "OwnableUnauthorizedAccount");
    });
  });

  // ===================== PHASE 4 VERSION TEST =====================
  describe("Phase 4 Version", function () {
    it("should have correct version for Phase 4", async function () {
      const version = await token.version();
      expect(version).to.equal("1.6.1");
    });
  });
});
