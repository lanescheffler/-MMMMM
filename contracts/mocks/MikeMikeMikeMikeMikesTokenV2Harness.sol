// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {MikeMikeMikeMikeMikesTokenV2} from "../v2/MikeMikeMikeMikeMikesTokenV2.sol";
import {BokkyPooBahsDateTimeLibrary} from "../dateTime/BokkyPooBahsDateTimeLibrary.sol";

/// @notice Test-only: lets tests and symbolic proofs place the token in states that take
///         years of real minting to reach (full weeks, empty leap pools, supply at the cap).
///         Never deploy this.
contract MikeMikeMikeMikeMikesTokenV2Harness is MikeMikeMikeMikeMikesTokenV2 {
    constructor(address initialOwner, address initialMintSigner, address vestingBeneficiary)
        MikeMikeMikeMikeMikesTokenV2(initialOwner, initialMintSigner, vestingBeneficiary)
    {}

    function setWeeklyAccounting(uint256 total, uint256 week, uint256 mintedInWeek) external {
        totalWeeklyMinted = total;
        weekMinted[week] = mintedInWeek;
    }

    function setLeapAccounting(uint256 allocated, uint256 released) external {
        leapPoolsAllocated = allocated;
        totalLeapReleased = released;
    }

    function setMintCount(address account, uint256 count) external {
        mintCount[account] = count;
    }

    function setLeapEvent(uint256 year, uint128 pool, uint256 totalWeight) external {
        leapEvents[year] = LeapEvent({
            pool: pool,
            closesAt: uint64(BokkyPooBahsDateTimeLibrary.timestampFromDate(year, 2, 29) + 36 hours),
            snapshotted: true,
            finalized: false,
            totalWeight: totalWeight
        });
        lastLeapYear = year;
    }

    function setLeapClaim(uint256 year, address account, uint128 weight, uint128 released) external {
        leapClaims[year][account] = LeapClaim({weight: weight, released: released});
    }

    function unusedLeapPool(uint256 year) external view returns (uint256) {
        return _unusedLeapPool(year);
    }

    function leapPoolAvailable() external view returns (uint256) {
        return _leapPoolAvailable(0);
    }
}
