// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {MikeMikeMikeMikeMikesTokenV2} from "../../contracts/v2/MikeMikeMikeMikeMikesTokenV2.sol";
import {BokkyPooBahsDateTimeLibrary} from "../../contracts/dateTime/BokkyPooBahsDateTimeLibrary.sol";

uint256 constant START_TIME = 1_822_348_800; // 2027-10-01 00:00 UTC, five months before leap day 2028

/// @dev Drives random sequences of time jumps, signed mints, leap registrations,
///      releases and burns against a single token.
contract Handler is Test {
    MikeMikeMikeMikeMikesTokenV2 public immutable token;
    uint256 private immutable signerPk;
    address[] private actors;
    uint256[] private leapYears;

    uint256 public mints;
    uint256 public registrations;
    uint256 public releases;
    uint256 public burned;

    constructor(MikeMikeMikeMikeMikesTokenV2 t, uint256 pk) {
        token = t;
        signerPk = pk;
        for (uint256 i = 0; i < 3; i++) {
            actors.push(address(uint160(0x10000 + i)));
        }
    }

    function warp(uint256 secondsForward) external {
        vm.warp(block.timestamp + bound(secondsForward, 1 hours, 10 days));
    }

    /// @dev Jumps to a random point inside the next weekly window.
    function warpIntoNextMintWindow(uint256 offset) external {
        uint256 start = token.PROGRAM_START();
        uint256 nextOpen = block.timestamp < start
            ? start
            : start + ((block.timestamp - start) / 7 days + 1) * 7 days;
        uint256 target = nextOpen + bound(offset, 0, 50 hours - 1);
        if (target < token.programEnd()) vm.warp(target);
    }

    /// @dev Jumps to a random point inside the next leap registration window.
    function warpIntoNextLeapWindow(uint256 offset) external {
        (uint256 y,,) = BokkyPooBahsDateTimeLibrary.timestampToDate(block.timestamp);
        for (uint256 year = y; year < y + 9; year++) {
            if (!((year % 4 == 0 && year % 100 != 0) || year % 400 == 0)) continue;
            uint256 feb29 = BokkyPooBahsDateTimeLibrary.timestampFromDate(year, 2, 29);
            uint256 target = feb29 - 14 hours + bound(offset, 0, 50 hours - 1);
            if (target > block.timestamp) {
                if (target < token.programEnd()) vm.warp(target);
                return;
            }
        }
    }

    function mint(uint256 actorSeed) external {
        address account = actors[actorSeed % actors.length];
        (bool open, uint256 week) = token.currentWeek();
        if (!open || !token.canMint(account)) return;
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerPk, _digest(account, week, deadline));
        token.mint(account, deadline, abi.encodePacked(r, s, v));
        mints++;
    }

    function register(uint256 actorSeed) external {
        address account = actors[actorSeed % actors.length];
        (bool open, uint256 year) = token.currentLeapWindow();
        if (!open || token.loyaltyWeight(account) < token.LEAP_LOYALTY_MIN()) return;
        (uint128 weight,) = token.leapClaims(year, account);
        if (weight != 0) return;
        (,,bool snapshotted,,) = token.leapEvents(year);
        if (!snapshotted) leapYears.push(year);
        vm.prank(account);
        token.registerForLeap();
        registrations++;
    }

    function release(uint256 actorSeed, uint256 yearSeed) external {
        if (leapYears.length == 0) return;
        address account = actors[actorSeed % actors.length];
        uint256 year = leapYears[yearSeed % leapYears.length];
        if (token.leapReleasable(account, year) == 0) return;
        vm.prank(account);
        token.releaseLeap(year);
        releases++;
    }

    function burn(uint256 actorSeed, uint256 amount) external {
        address account = actors[actorSeed % actors.length];
        uint256 balance = token.balanceOf(account);
        if (balance == 0) return;
        amount = bound(amount, 1, balance);
        vm.prank(account);
        token.burn(amount);
        burned += amount;
    }

    function leapYearCount() external view returns (uint256) {
        return leapYears.length;
    }

    function leapYearAt(uint256 i) external view returns (uint256) {
        return leapYears[i];
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function actorAt(uint256 i) external view returns (address) {
        return actors[i];
    }

    function _digest(address account, uint256 week, uint256 deadline) private view returns (bytes32) {
        (, string memory name, string memory version, uint256 chainId, address verifying,,) = token.eip712Domain();
        bytes32 domainSeparator = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes(version)),
                chainId,
                verifying
            )
        );
        bytes32 structHash = keccak256(abi.encode(token.MINT_TYPEHASH(), account, week, deadline));
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
    }
}

contract MikeMikeMikeMikeMikesTokenV2InvariantTest is Test {
    MikeMikeMikeMikeMikesTokenV2 private token;
    Handler private handler;

    function setUp() public {
        vm.warp(START_TIME);
        uint256 pk = 0xA11CE;
        token = new MikeMikeMikeMikeMikesTokenV2(address(this), vm.addr(pk), address(0xBEEF));
        handler = new Handler(token, pk);
        targetContract(address(handler));
    }

    function invariant_mintedWithinElapsedWeeklyBudget() public view {
        assertLe(token.totalMinted(), token.OWNER_ALLOCATION() + token.WEEKLY_CAP() * token.windowsOpened());
    }

    function invariant_mintedPlusReservedWithinBudget() public view {
        assertLe(token.totalWeeklyMinted() + token.leapPoolsAllocated(), token.WEEKLY_CAP() * token.windowsOpened());
    }

    function invariant_neverExceedsMaxSupply() public view {
        assertLe(token.totalMinted(), token.MAX_SUPPLY());
    }

    function invariant_leapReleasesNeverExceedPools() public view {
        assertLe(token.totalLeapReleased(), token.leapPoolsAllocated());
    }

    function invariant_supplyNeverExceedsMinted() public view {
        assertLe(token.totalSupply(), token.totalMinted());
    }

    function invariant_exactSupplyAccounting() public view {
        assertEq(token.totalSupply() + handler.burned(), token.totalMinted());
    }

    function invariant_currentWeekNeverOverCap() public view {
        (, uint256 week) = token.currentWeek();
        assertLe(token.weekMinted(week), token.WEEKLY_CAP());
    }

    /// @dev Each leap's releases stay within min(pool, 5 tokens x registered Wednesdays).
    function invariant_perLeapReleasesWithinCappedPool() public view {
        for (uint256 i = 0; i < handler.leapYearCount(); i++) {
            uint256 year = handler.leapYearAt(i);
            (uint128 pool,,,, uint256 totalWeight) = token.leapEvents(year);
            uint256 ceiling = totalWeight * token.LEAP_TOKENS_PER_WEDNESDAY();
            uint256 effective = pool < ceiling ? pool : ceiling;
            uint256 released;
            for (uint256 a = 0; a < handler.actorCount(); a++) {
                (uint128 weight, uint128 r) = token.leapClaims(year, handler.actorAt(a));
                released += r;
                assertLe(r, uint256(weight) * token.LEAP_TOKENS_PER_WEDNESDAY());
            }
            assertLe(released, effective);
        }
    }
}

/// @dev Invariant fuzzing ignores reverting handler calls by default, so this proves
///      every handler path really executes rather than the invariants passing vacuously.
contract MikeMikeMikeMikeMikesTokenV2HandlerSmokeTest is Test {
    uint256 constant LEAP_2028_REGISTRATION = 1_835_352_000; // 2028-02-28 12:00 UTC

    function test_handlerExercisesMintRegisterAndRelease() public {
        vm.warp(START_TIME);
        uint256 pk = 0xA11CE;
        MikeMikeMikeMikeMikesTokenV2 token =
            new MikeMikeMikeMikeMikesTokenV2(address(this), vm.addr(pk), address(0xBEEF));
        Handler handler = new Handler(token, pk);

        vm.warp(token.PROGRAM_START() + 60);
        for (uint256 w = 0; w < 20; w++) {
            for (uint256 a = 0; a < 3; a++) {
                handler.mint(a);
            }
            vm.warp(block.timestamp + 7 days);
        }
        assertEq(token.totalWeeklyMinted(), 3 * 20 * 1e18);

        vm.warp(LEAP_2028_REGISTRATION);
        for (uint256 a = 0; a < 3; a++) {
            handler.register(a);
        }
        assertEq(handler.leapYearCount(), 1);
        (uint128 pool,,,, uint256 totalWeight) = token.leapEvents(2028);
        assertGt(pool, 0);
        assertEq(totalWeight, 3 * 20);

        vm.warp(block.timestamp + 30 days);
        for (uint256 a = 0; a < 3; a++) {
            handler.release(a, 0);
        }
        assertGt(token.totalLeapReleased(), 0);
    }
}

/// @dev Cross-checks the contract's arithmetic weekly window against an independent
///      calendar definition of "Wednesday somewhere on Earth" (UTC+14 to UTC-12).
contract MikeMikeMikeMikeMikesTokenV2WindowFuzzTest is Test {
    MikeMikeMikeMikeMikesTokenV2 private token;

    function setUp() public {
        vm.warp(START_TIME);
        token = new MikeMikeMikeMikeMikesTokenV2(address(this), address(0xA11CE), address(0xBEEF));
    }

    function testFuzz_windowIsWednesdayAnywhereOnEarth(uint256 t) public {
        t = bound(t, token.PROGRAM_START(), token.programEnd() - 1);
        vm.warp(t);
        (bool open,) = token.currentWeek();

        uint256 dow = BokkyPooBahsDateTimeLibrary.getDayOfWeek(t);
        uint256 hour = BokkyPooBahsDateTimeLibrary.getHour(t);
        bool expected = (dow == 2 && hour >= 10) || dow == 3 || (dow == 4 && hour < 12);
        assertEq(open, expected);
    }

    function testFuzz_leapWindowIsFeb29AnywhereOnEarth(uint256 t) public {
        t = bound(t, START_TIME, token.programEnd() - 1);
        _assertLeapWindow(t);
    }

    /// @dev Concentrates samples within +/-3 days of each Feb 29 in the program,
    ///      including 2100, which is not a leap year.
    function testFuzz_leapWindowEdges(uint256 yearSeed, uint256 offset) public {
        uint256 year = 2028 + 4 * (yearSeed % 19);
        uint256 t = BokkyPooBahsDateTimeLibrary.timestampFromDate(year, 2, 28) - 2 days + bound(offset, 0, 6 days);
        if (t >= token.programEnd()) return;
        _assertLeapWindow(t);
    }

    function _assertLeapWindow(uint256 t) private {
        vm.warp(t);
        (bool open,) = token.currentLeapWindow();

        (uint256 y, uint256 m, uint256 d) = BokkyPooBahsDateTimeLibrary.timestampToDate(t);
        uint256 hour = BokkyPooBahsDateTimeLibrary.getHour(t);
        bool leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
        bool expected = leap
            && ((m == 2 && d == 28 && hour >= 10) || (m == 2 && d == 29) || (m == 3 && d == 1 && hour < 12));
        assertEq(open, expected);
    }
}
