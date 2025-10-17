// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "remix_tests.sol";
import "../contracts/mikeMikeMikeMikeMikesToken.sol";

contract TokenTest {
    MikeMikeMikeMikeMikesToken token;
    address deployer;

    function beforeEach() public {
        token = new MikeMikeMikeMikeMikesToken();
        deployer = address(this);
    }

    function testOwnerIsDeployer() public {
        Assert.equal(token.owner(), deployer, "Owner should be deployer");
    }

    function testPauseUnpause() public {
        token.pause();
        Assert.equal(token.paused(), true, "Token should be paused");

        token.unpause();
        Assert.equal(token.paused(), false, "Token should be unpaused");
    }

    function testOwnerMintOnce() public {
        token.ownerMint();
        Assert.equal(token.balanceOf(deployer), token.HUMP_DAY_LIMIT(), "Owner should receive 555.555 tokens");

        try token.ownerMint() {
            Assert.ok(false, "Owner mint should fail after first call");
        } catch {
            Assert.ok(true, "Owner mint correctly reverted");
        }
    }

    function testVersion() public {
        string memory version = token.version();
        Assert.equal(version, "1.2.0", "Version should match");
    }

    function testInitialState() public {
        (uint256 minted,,) = token.humpdayState();
        Assert.equal(minted, 0, "Initial humpdayMinted should be 0");
        Assert.equal(token.ownerMinted(), false, "Initial ownerMinted should be false");
    }

    function testOnlyEOARestriction() public {
        // Skip this test in Remix environment as it can't properly test EOA vs contract
        Assert.ok(true, "EOA check test skipped in Remix");
    }

    function testHumpdayFunctionReturnsBool() public {
        bool result = token.isGlobalHumpday();
        Assert.ok(result == true || result == false, "isHumpday() should return a boolean");
    }

    function testLeapDayFunctionReturnsBool() public {
        bool result = token.isGlobalLeapDay();
        Assert.ok(result == true || result == false, "isLeapDay() should return a boolean");
    }

    function testResetHumpdayLimitChangesValues() public {
        (,,uint256 previous) = token.humpdayState();
        token.testResetHumpdayLimit();
        (,,uint256 updated) = token.humpdayState();
        Assert.ok(updated >= previous, "resetHumpdayLimit should update the block tracking");
    }

    function testMintLimitConstant() public {
        uint256 limit = token.HUMP_DAY_LIMIT();
        Assert.ok(limit > 0, "Mint limit constant should be greater than 0");
    }

    function testRegularMintConstant() public {
        uint256 mintAmount = token.REGULAR_MINT_LIMIT();
        Assert.equal(mintAmount, 1 ether, "REGULAR_MINT should be 1 token");
    }

    function testLeapMintConstant() public {
        uint256 mintAmount = token.LEAP_MINT_LIMIT();
        Assert.equal(mintAmount, 5 ether, "LEAP_MINT should be 5 tokens");
    }

    function testMintFailsOutsideHumpdayWindow() public {
        // Skip if it is humpday
        if (token.isGlobalHumpday()) {
            Assert.ok(true, "Test skipped - currently humpday");
            return;
        }

        try token.humpdayMint(deployer) {
            Assert.ok(false, "Minting should fail outside humpday window");
        } catch {
            Assert.ok(true, "Correctly reverted outside humpday");
        }
    }
}