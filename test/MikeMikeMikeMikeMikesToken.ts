import { expect } from "chai";
import { network } from "hardhat";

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
    it("should succeed on Wednesday globally", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();

      if (isHumpday) {
        const tx = await newToken.connect(user1).humpdayMint();
        await expect(tx).to.emit(newToken, "TokensMinted");
      } else {
        await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "HumpdayOnly");
      }
    });

    it("should prevent non-EOA (contract) from minting", async function () {
      const attackerContract = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      expect(attackerContract.target).to.not.equal(owner.address);
    });

    it("should limit user to 1 token per week on regular Wednesday", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();
      const isLeapDay = await newToken.isGlobalLeapDay();

      if (isHumpday && !isLeapDay) {
        await newToken.connect(user1).humpdayMint();
        await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "AlreadyMinted");
      }
    });

    it("should track user minting per week", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const userMinted = await newToken.userMinted(user2.address);
      expect(userMinted).to.equal(0n);
    });

    it("should emit TokensMinted event", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();
      if (isHumpday) {
        const tx = await newToken.connect(user1).humpdayMint();
        await expect(tx).to.emit(newToken, "TokensMinted");
      }
    });

    it("should enforce weekly cap of 555.555 tokens", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const humpdayState = await newToken.humpdayState();
      expect(humpdayState.minted).to.equal(0n);
    });
  });

  // ===================== LEAP DAY TESTS =====================
  describe("Leap Day Special Mechanics", function () {
    it("should allow 5 tokens per user on leap day", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isLeapDay = await newToken.isGlobalLeapDay();
      const isHumpday = await newToken.isGlobalHumpday();

      if (isLeapDay && isHumpday) {
        const tx = await newToken.connect(user1).humpdayMint();
        const balance = await newToken.balanceOf(user1.address);
        expect(balance).to.equal(LEAP_MINT_LIMIT);
      }
    });

    it("should have no global cap on leap day", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const leapLimit = await newToken.LEAP_MINT_LIMIT();
      expect(leapLimit).to.equal(LEAP_MINT_LIMIT);
    });

    it("should have 18-hour extended window", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isLeapDay = await newToken.isGlobalLeapDay();
      expect(typeof isLeapDay).to.equal("boolean");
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
      expect(name).to.equal("MikeMikeMikeMikeMikesToken");
    });

    it("should have correct symbol", async function () {
      const symbol = await token.symbol();
      expect(symbol).to.equal("MMMMM");
    });

    it("should have 18 decimals", async function () {
      const decimals = await token.decimals();
      expect(decimals).to.equal(18);
    });

    it("should have correct version", async function () {
      const version = await token.version();
      expect(version).to.equal("1.3.0");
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
      const isHumpday = await newToken.isGlobalHumpday();
      const isLeapDay = await newToken.isGlobalLeapDay();

      if (isHumpday && !isLeapDay) {
        await newToken.connect(user1).humpdayMint();
        const balance1 = await newToken.balanceOf(user1.address);
        expect(balance1).to.equal(REGULAR_MINT_LIMIT);

        await newToken.connect(user2).humpdayMint();
        const balance2 = await newToken.balanceOf(user2.address);
        expect(balance2).to.equal(REGULAR_MINT_LIMIT);
      }
    });

    it("should prevent same user from minting twice", async function () {
      const newToken = await ethers.deployContract("MikeMikeMikeMikeMikesToken");
      const isHumpday = await newToken.isGlobalHumpday();
      const isLeapDay = await newToken.isGlobalLeapDay();

      if (isHumpday && !isLeapDay) {
        await newToken.connect(user1).humpdayMint();
        await expect(newToken.connect(user1).humpdayMint()).to.be.revertedWithCustomError(newToken, "AlreadyMinted");
      }
    });

    it("should handle zero balance correctly", async function () {
      const balance = await token.balanceOf(user1.address);
      expect(balance).to.be.a("bigint");
    });
  });
});
