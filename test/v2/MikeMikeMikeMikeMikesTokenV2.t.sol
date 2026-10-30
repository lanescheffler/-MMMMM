// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {MikeMikeMikeMikeMikesTokenV2} from "../../contracts/v2/MikeMikeMikeMikeMikesTokenV2.sol";
import {MikeMikeMikeMikeMikesTokenV2Harness} from "../../contracts/mocks/MikeMikeMikeMikeMikesTokenV2Harness.sol";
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
    uint256 public previewMismatches;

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
        uint256 preview = token.currentLeapPool();
        if (preview == 0) return;
        if (!snapshotted) leapYears.push(year);
        vm.prank(account);
        token.registerForLeap();
        registrations++;
        (uint128 pool,,,,) = token.leapEvents(year);
        if (pool != preview) previewMismatches++;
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

    function invariant_leapPoolPreviewMatchesSnapshot() public view {
        assertEq(handler.previewMismatches(), 0);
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

/// @dev States that take years of real minting to reach, set directly through the harness.
contract MikeMikeMikeMikeMikesTokenV2EdgeCaseTest is Test {
    uint256 constant PK = 0xA11CE;
    address constant ALICE = address(0xA1);

    MikeMikeMikeMikeMikesTokenV2Harness private token;

    function setUp() public {
        vm.warp(START_TIME);
        token = new MikeMikeMikeMikeMikesTokenV2Harness(address(this), vm.addr(PK), address(0xBEEF));
    }

    function _warpToLeapRegistration(uint256 year) private {
        vm.warp(BokkyPooBahsDateTimeLibrary.timestampFromDate(year, 2, 28) + 12 hours);
    }

    function test_emptyLeapPoolRevertsAndKeepsLoyalty() public {
        token.setMintCount(ALICE, 10);
        _warpToLeapRegistration(2028);
        token.setWeeklyAccounting(token.windowsClosed() * token.WEEKLY_CAP(), 0, 0);
        assertEq(token.currentLeapPool(), 0);

        vm.prank(ALICE);
        vm.expectRevert(MikeMikeMikeMikeMikesTokenV2.EmptyLeapPool.selector);
        token.registerForLeap();

        assertEq(token.loyaltyWeight(ALICE), 10);
        (,, bool snapshotted,,) = token.leapEvents(2028);
        assertFalse(snapshotted);
        assertEq(token.lastLeapYear(), 0);
    }

    function test_currentLeapPoolIncludesBudgetReturnedByPreviousLeap() public {
        uint256 cap = token.WEEKLY_CAP();
        token.setMintCount(ALICE, 10);
        _warpToLeapRegistration(2028);
        token.setWeeklyAccounting(token.windowsClosed() * cap - 1_000e18, 0, 0);
        assertEq(token.currentLeapPool(), 1_000e18);
        vm.prank(ALICE);
        token.registerForLeap();
        assertEq(token.currentLeapPool(), 1_000e18);

        // Alice's 10 Wednesdays cap her at 50 of the 1,000; the other 950 return at the next snapshot.
        token.setMintCount(ALICE, 20);
        _warpToLeapRegistration(2032);
        token.setWeeklyAccounting(token.windowsClosed() * cap - 1_000e18 - 100e18, 0, 0);
        assertEq(token.leapPoolAvailable(), 100e18);
        assertEq(token.currentLeapPool(), 1_050e18);

        vm.prank(ALICE);
        token.registerForLeap();
        (uint128 pool2032,,,,) = token.leapEvents(2032);
        (uint128 pool2028,,, bool finalized,) = token.leapEvents(2028);
        assertEq(pool2032, 1_050e18);
        assertEq(pool2028, 50e18);
        assertTrue(finalized);
        assertEq(token.leapPoolsAllocated(), 1_100e18);
    }

    /// @dev Feb 29 2028 is a Tuesday, so a weekly window is open during registration: the open
    ///      week's mints must be excluded from the closed-week count, not added to it.
    function test_leapPoolExcludesTheOpenWeeksMints() public {
        uint256 cap = token.WEEKLY_CAP();
        token.setMintCount(ALICE, 10);
        vm.warp(BokkyPooBahsDateTimeLibrary.timestampFromDate(2028, 2, 29) + 12 hours);
        (bool open, uint256 week) = token.currentWeek();
        assertTrue(open);
        token.setWeeklyAccounting(token.windowsClosed() * cap - 1_000e18 + 200e18, week, 200e18);

        assertEq(token.currentLeapPool(), 1_000e18);
        vm.prank(ALICE);
        token.registerForLeap();
        (uint128 pool,,,,) = token.leapEvents(2028);
        assertEq(pool, 1_000e18);
    }

    /// @dev Exhaustive over every possible window count: the multiplication facts the symbolic
    ///      supply proof (check_invariantImpliesSupplyBounds) relies on but SMT solvers cannot
    ///      handle, and the 2**96 bound that proof assumes for every budget and amount.
    function test_weeklyBudgetArithmeticForEveryWeekCount() public view {
        uint256 cap = token.WEEKLY_CAP();
        uint256 owner = token.OWNER_ALLOCATION();
        uint256 maxSupply = token.MAX_SUPPLY();
        assertLt(maxSupply, 2 ** 96);
        for (uint256 opened = 0; opened <= token.LIFETIME_WEEKS(); opened++) {
            assertLe(owner + cap * opened, maxSupply);
            if (opened > 0) assertEq(cap * opened, cap * (opened - 1) + cap);
        }
        assertEq(owner + cap * token.LIFETIME_WEEKS(), maxSupply);
    }

    /// @dev Mon Feb 28 2028: no weekly window is open, so the most recent week is closed and
    ///      its mints count as claimed. Nothing may be subtracted for an "open" week.
    function test_leapPoolCountsTheLastClosedWeeksMints() public {
        uint256 cap = token.WEEKLY_CAP();
        token.setMintCount(ALICE, 10);
        _warpToLeapRegistration(2028);
        (bool open, uint256 week) = token.currentWeek();
        assertFalse(open);
        token.setWeeklyAccounting(token.windowsClosed() * cap - 1_000e18, week, 200e18);

        vm.prank(ALICE);
        token.registerForLeap();
        (uint128 pool,,,,) = token.leapEvents(2028);
        assertEq(pool, 1_000e18);
    }

    /// @dev Finalizing subtracts exactly the returned amount, even when older pools are reserved too.
    function test_finalizingReturnsExactlyTheUnusedPool() public {
        uint256 cap = token.WEEKLY_CAP();
        token.setMintCount(ALICE, 10);
        _warpToLeapRegistration(2028);
        token.setWeeklyAccounting(token.windowsClosed() * cap - 1_000e18, 0, 0);
        vm.prank(ALICE);
        token.registerForLeap();
        token.setLeapAccounting(10_000e18, 0); // 9,000 more reserved by hypothetical older pools

        token.setMintCount(ALICE, 20);
        _warpToLeapRegistration(2032);
        token.setWeeklyAccounting(token.windowsClosed() * cap - 10_000e18 - 100e18, 0, 0);
        vm.prank(ALICE);
        token.registerForLeap();
        (uint128 pool2032,,,,) = token.leapEvents(2032);
        assertEq(pool2032, 1_050e18);
        assertEq(token.leapPoolsAllocated(), 10_000e18 - 950e18 + 1_050e18);
    }

    /// @dev The leap window opens at exactly Feb 28 10:00:00 UTC and closes at exactly Mar 1 12:00:00 UTC.
    function test_leapWindowBoundariesToTheSecond() public {
        uint256 feb29 = BokkyPooBahsDateTimeLibrary.timestampFromDate(2028, 2, 29);
        uint256[4] memory times = [feb29 - 14 hours - 1, feb29 - 14 hours, feb29 + 36 hours - 1, feb29 + 36 hours];
        bool[4] memory expected = [false, true, true, false];
        for (uint256 i = 0; i < 4; i++) {
            vm.warp(times[i]);
            (bool open,) = token.currentLeapWindow();
            assertEq(open, expected[i]);
        }
    }

    /// @dev Registration and release credit msg.sender, never tx.origin (vm.prank changes only msg.sender).
    function test_leapRegistrationAndReleaseCreditTheCaller() public {
        token.setMintCount(ALICE, 10);
        _warpToLeapRegistration(2028);
        token.setWeeklyAccounting(token.windowsClosed() * token.WEEKLY_CAP() - 1_000e18, 0, 0);

        vm.expectEmit(address(token));
        emit MikeMikeMikeMikeMikesTokenV2.LeapRegistered(ALICE, 2028, 10);
        vm.prank(ALICE);
        token.registerForLeap();
        assertEq(token.loyaltyWeight(ALICE), 0);
        assertEq(token.mintCountAtLastLeap(ALICE), 10);

        (,uint64 closesAt,,,) = token.leapEvents(2028);
        vm.warp(closesAt + token.LEAP_STREAM_DURATION());
        vm.expectEmit(address(token));
        emit MikeMikeMikeMikeMikesTokenV2.LeapReleased(ALICE, 2028, 50e18);
        vm.prank(ALICE);
        token.releaseLeap(2028);
        assertEq(token.balanceOf(ALICE), 50e18);
        (, uint128 released) = token.leapClaims(2028, ALICE);
        assertEq(released, 50e18);
    }

    function test_mintReachingExactlyMaxSupplySucceeds() public {
        Handler handler = new Handler(token, PK);
        vm.warp(token.PROGRAM_START() + 60);
        token.setWeeklyAccounting(token.MAX_SUPPLY() - token.OWNER_ALLOCATION() - 1e18, 0, 0);
        handler.mint(0);
        assertEq(token.totalMinted(), token.MAX_SUPPLY());
    }

    function test_windowCountersAreExact() public {
        uint256 start = token.PROGRAM_START();
        assertEq(token.windowsOpened(), 0);
        vm.warp(start);
        assertEq(token.windowsOpened(), 1);
        assertEq(token.windowsClosed(), 0);
        vm.warp(start + 50 hours);
        assertEq(token.windowsOpened(), 1);
        assertEq(token.windowsClosed(), 1);
        vm.warp(start + 5 * 7 days + 1 hours);
        assertEq(token.windowsOpened(), 6);
        assertEq(token.windowsClosed(), 5);
        vm.warp(start + 1_000 * 7 days + 60 hours);
        assertEq(token.windowsOpened(), 1_001);
        assertEq(token.windowsClosed(), 1_001);
    }

    function test_mintBeyondMaxSupplyReverts() public {
        Handler handler = new Handler(token, PK);
        vm.warp(token.PROGRAM_START() + 60);
        token.setWeeklyAccounting(token.MAX_SUPPLY() - token.OWNER_ALLOCATION(), 0, 0);

        vm.expectRevert(MikeMikeMikeMikeMikesTokenV2.MaxSupplyExceeded.selector);
        handler.mint(0);
    }

    /// @dev Pro-rata rounding: three claimants releasing at arbitrary times never take more
    ///      than the effective pool, nor more than 5 tokens per Wednesday each.
    /// forge-config: default.fuzz.runs = 10000
    function testFuzz_leapReleasesNeverExceedEffectivePool(
        uint128 pool,
        uint256 weightA,
        uint256 weightB,
        uint256 weightC,
        uint256 t1,
        uint256 t2
    ) public {
        pool = uint128(bound(pool, 1, token.LEAP_POOL_CAP()));
        weightA = bound(weightA, 1, 3_796);
        weightB = bound(weightB, 1, 3_796);
        weightC = bound(weightC, 1, 3_796);
        uint256 totalWeight = weightA + weightB + weightC;
        token.setLeapEvent(2028, pool, totalWeight);
        token.setLeapAccounting(pool, 0);
        address[3] memory claimants = [address(0xA1), address(0xB1), address(0xC1)];
        uint256[3] memory weights = [weightA, weightB, weightC];
        for (uint256 i = 0; i < 3; i++) {
            token.setLeapClaim(2028, claimants[i], uint128(weights[i]), 0);
        }

        (,uint64 closesAt,,,) = token.leapEvents(2028);
        uint256 first = closesAt + bound(t1, 0, 60 weeks);
        uint256 second = first + bound(t2, 0, 60 weeks);
        for (uint256 step = 0; step < 2; step++) {
            vm.warp(step == 0 ? first : second);
            for (uint256 i = 0; i < 3; i++) {
                if (token.leapReleasable(claimants[i], 2028) == 0) continue;
                vm.prank(claimants[i]);
                token.releaseLeap(2028);
            }
        }

        uint256 ceiling = totalWeight * token.LEAP_TOKENS_PER_WEDNESDAY();
        uint256 effective = pool < ceiling ? pool : ceiling;
        assertLe(token.totalLeapReleased(), effective);
        for (uint256 i = 0; i < 3; i++) {
            assertLe(token.balanceOf(claimants[i]), weights[i] * token.LEAP_TOKENS_PER_WEDNESDAY());
        }
    }

    function test_weeklyRemainingIsZeroWhilePaused() public {
        vm.warp(token.PROGRAM_START() + 60);
        assertEq(token.weeklyRemaining(), token.WEEKLY_CAP());
        token.pause();
        assertEq(token.weeklyRemaining(), 0);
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

    /// @dev Whenever it is deployed, the program starts at the first Tue 10:00 UTC at or after
    ///      deployment, so proofs made for one deployment date carry over to every other.
    function testFuzz_programStartsAtTheNextWindowFromAnyDeployTime(uint256 deployTime) public {
        deployTime = bound(deployTime, 1_700_000_000, 4_000_000_000);
        vm.warp(deployTime);
        MikeMikeMikeMikeMikesTokenV2 t = new MikeMikeMikeMikeMikesTokenV2(address(this), address(0xA11CE), address(0xBEEF));
        uint256 start = t.PROGRAM_START();
        assertGe(start, deployTime);
        assertLt(start, deployTime + 7 days);
        assertEq(BokkyPooBahsDateTimeLibrary.getDayOfWeek(start), 2); // Tuesday
        assertEq(BokkyPooBahsDateTimeLibrary.getHour(start), 10);
        assertEq(start % 1 hours, 0);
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
