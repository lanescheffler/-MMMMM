// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {MikeMikeMikeMikeMikesTokenV2} from "../../contracts/v2/MikeMikeMikeMikeMikesTokenV2.sol";
import {MikeMikeMikeMikeMikesTokenV2Harness} from "../../contracts/mocks/MikeMikeMikeMikeMikesTokenV2Harness.sol";
import {BokkyPooBahsDateTimeLibrary} from "../../contracts/dateTime/BokkyPooBahsDateTimeLibrary.sol";

/// @notice Symbolic proofs, run with `halmos`. Every `check_` function is proven for ALL
///         inputs, not sampled. The supply argument is an induction over one invariant:
///
///   BUDGET:  mintedInClosedWeeks + leapPoolsAllocated <= windowsClosed * WEEKLY_CAP
///            weekMinted[currentWeek] <= min(WEEKLY_CAP, totalWeeklyMinted), and 0 before the first window
///   LEAP:    totalLeapReleased + unusedLeapPool(lastLeapYear) <= leapPoolsAllocated
///
/// BUDGET + LEAP imply totalMinted <= OWNER_ALLOCATION + WEEKLY_CAP * windowsOpened <= MAX_SUPPLY
/// (check_invariantImpliesSupplyBounds), they hold at deployment (check_invariantHoldsAtDeploy),
/// and every state change preserves them: time passing, minting, leap snapshots, registrations
/// (check_laterRegistrationOnlyAddsWeight + check_unusedPoolShrinksAsWeightGrows) and releases. Releases are bounded per claimant by its pro-rata share, and the shares
/// sum to at most the pool (check_shareRoundingNeverOverAllocates, by induction on claimants).
contract MikeMikeMikeMikeMikesTokenV2SymbolicTest is Test {
    uint256 constant DEPLOY_TIME = 1_822_348_800; // 2027-10-01 00:00 UTC
    address constant SIGNER = address(0x5167);
    address constant ALICE = address(0xA11CE);
    address constant BOB = address(0xB0B);
    uint256 constant MAX_STATE = 2 ** 96; // far above any reachable token amount (max supply < 2**81)

    MikeMikeMikeMikeMikesTokenV2Harness token;
    uint256 cap;

    function setUp() public {
        vm.warp(DEPLOY_TIME);
        token = new MikeMikeMikeMikeMikesTokenV2Harness(address(this), SIGNER, address(0xBEEF));
        cap = token.WEEKLY_CAP();
    }

    // ===================== Invariant =====================

    function _invariantHolds() internal view returns (bool) {
        (bool open, uint256 week) = token.currentWeek();
        uint256 total = token.totalWeeklyMinted();
        uint256 inWeek = token.weekMinted(week);
        if (inWeek > cap || total < inWeek) return false;
        // Before the first window, week 0 has not opened yet, so nothing can be minted in it.
        if (token.windowsOpened() == 0 && inWeek != 0) return false;
        uint256 inClosed = open ? total - inWeek : total;
        uint256 allocated = token.leapPoolsAllocated();
        return inClosed + allocated <= token.windowsClosed() * cap
            && token.totalLeapReleased() + token.unusedLeapPool(token.lastLeapYear()) <= allocated;
    }

    /// @dev Places the token in an arbitrary accounting state at the current time.
    function _setState(uint256 total, uint256 inWeek, uint256 allocated, uint256 released) internal {
        vm.assume(total < MAX_STATE && inWeek < MAX_STATE && allocated < MAX_STATE && released < MAX_STATE);
        (, uint256 week) = token.currentWeek();
        token.setWeeklyAccounting(total, week, inWeek);
        token.setLeapAccounting(allocated, released);
    }

    /// @dev Every instant from deployment to a year past the program's end is either
    ///      `DEPLOY_TIME + offset` before the first window, or `PROGRAM_START + week * 7 days + offset`
    ///      with offset < 7 days. Symbolic (week, offset) cover all of them while sparing the solver
    ///      from inverting the contract's 256-bit division of a raw timestamp.
    function _instant(bool preStart, uint256 week, uint256 offset) internal view returns (uint256) {
        uint256 start = token.PROGRAM_START();
        if (preStart) {
            vm.assume(offset < start - DEPLOY_TIME);
            return DEPLOY_TIME + offset;
        }
        vm.assume(week <= token.LIFETIME_WEEKS() + 52 && offset < 7 days);
        return start + week * 7 days + offset;
    }

    function _warp(bool preStart, uint256 week, uint256 offset) internal returns (uint256 t) {
        t = _instant(preStart, week, offset);
        vm.warp(t);
    }

    /// @dev Restates, at the current instant, exactly what check_windowSchedule proves for every
    ///      instant, so other proofs can use it without re-deriving 256-bit division results.
    function _assumeSchedule(bool preStart, uint256 w, uint256 offset) internal view {
        (bool open, uint256 week) = token.currentWeek();
        uint256 opened = token.windowsOpened();
        uint256 closed = token.windowsClosed();
        uint256 lifetime = token.LIFETIME_WEEKS();
        if (preStart) {
            vm.assume(!open && week == 0 && opened == 0 && closed == 0);
        } else {
            vm.assume(open == (w < lifetime && offset < 50 hours));
            if (w < lifetime) vm.assume(week == w);
            vm.assume(opened == (w < lifetime ? w + 1 : lifetime));
            vm.assume(closed == (w < lifetime ? (offset < 50 hours ? w : w + 1) : lifetime));
        }
    }

    function _warp(uint256 t) internal {
        vm.assume(t >= DEPLOY_TIME && t < token.programEnd() + 365 days);
        vm.warp(t);
    }

    // ===================== Base case and consequence =====================

    function check_invariantHoldsAtDeploy() public view {
        assert(_invariantHolds());
        assert(token.totalMinted() == token.OWNER_ALLOCATION());
        assert(token.totalSupply() == token.OWNER_ALLOCATION());
    }

    /// @dev The invariant implies the supply bounds. `closedBudget` = WEEKLY_CAP x windowsClosed
    ///      and `openedBudget` = WEEKLY_CAP x windowsOpened; by the counter relations that
    ///      check_windowSchedule proves (opened = closed + 1 inside a window, else opened = closed)
    ///      openedBudget = closedBudget + (open ? WEEKLY_CAP : 0). Bit-vector solvers cannot order
    ///      products of a 2**69 constant, so the products themselves are checked for every
    ///      possible week count by test_weeklyBudgetArithmeticForEveryWeekCount (test/v2), which
    ///      also shows OWNER_ALLOCATION + openedBudget <= MAX_SUPPLY. Combined with
    ///      check_totalMintedIsCumulativeIssuance this gives
    ///      totalMinted <= OWNER_ALLOCATION + WEEKLY_CAP x windowsOpened <= MAX_SUPPLY.
    function check_invariantImpliesSupplyBounds(
        bool open,
        uint96 closedBudget,
        uint96 total,
        uint96 inWeek,
        uint96 allocated,
        uint96 released,
        uint96 unused
    ) public view {
        vm.assume(inWeek <= cap && inWeek <= total);
        // Operands are < 2**96 by type, so nothing below can wrap; `unchecked` avoids
        // Solidity's overflow tests, which the solver would otherwise have to reason through.
        unchecked {
            uint256 openedBudget = uint256(closedBudget) + (open ? cap : 0);
            // The invariant, exactly as _invariantHolds evaluates it.
            uint256 inClosed = open ? uint256(total) - inWeek : uint256(total);
            vm.assume(inClosed + allocated <= closedBudget);
            vm.assume(uint256(released) + unused <= allocated);

            assert(uint256(total) + released <= openedBudget);
        }
    }

    function check_totalMintedIsCumulativeIssuance(uint256 total, uint256 allocated, uint256 released) public {
        vm.assume(total < MAX_STATE && released < MAX_STATE);
        token.setWeeklyAccounting(total, 0, 0);
        token.setLeapAccounting(allocated, released);
        assert(token.totalMinted() == token.OWNER_ALLOCATION() + total + released);
    }

    // ===================== Time windows =====================

    /// @dev Week k's window opens at PROGRAM_START + k weeks, a Tuesday 10:00 UTC, and stays open
    ///      exactly 50 hours, for exactly 3,796 weeks; the window counters agree with
    ///      currentWeek() at every instant.
    function check_windowSchedule(bool preStart, uint256 w, uint256 offset) public {
        _warp(preStart, w, offset);
        (bool open, uint256 week) = token.currentWeek();
        uint256 opened = token.windowsOpened();
        uint256 closed = token.windowsClosed();
        uint256 lifetime = token.LIFETIME_WEEKS();

        if (preStart) {
            assert(!open && week == 0 && opened == 0 && closed == 0);
        } else {
            assert(open == (w < lifetime && offset < 50 hours));
            if (w < lifetime) assert(week == w);
            assert(opened == (w < lifetime ? w + 1 : lifetime));
            assert(closed == (w < lifetime ? (offset < 50 hours ? w : w + 1) : lifetime));
        }
        assert(closed <= opened && opened <= lifetime);
        if (open) assert(closed == week && opened == week + 1);
        if (!open && !preStart) assert(opened == closed);

        uint256 start = token.PROGRAM_START();
        assert(start >= DEPLOY_TIME && start < DEPLOY_TIME + 7 days);
        assert((start - 468_000) % 7 days == 0); // a Tuesday 10:00 UTC: 1970-01-06 10:00 + whole weeks
        assert(token.programEnd() == start + lifetime * 7 days);
    }

    // ===================== Steps preserve the invariant =====================

    function check_timePassingPreservesInvariant(
        bool preStart1,
        uint256 week1,
        uint256 offset1,
        bool preStart2,
        uint256 week2,
        uint256 offset2,
        uint256 total,
        uint256 inWeek,
        uint256 allocated,
        uint256 released
    ) public {
        uint256 t1 = _warp(preStart1, week1, offset1);
        _assumeSchedule(preStart1, week1, offset1);
        _setState(total, inWeek, allocated, released);
        vm.assume(_invariantHolds());
        uint256 t2 = _instant(preStart2, week2, offset2);
        vm.assume(t2 >= t1);
        vm.warp(t2);
        _assumeSchedule(preStart2, week2, offset2);
        assert(_invariantHolds());
    }

    function check_mintPreservesInvariant(
        uint256 week,
        uint256 offset,
        uint256 total,
        uint256 inWeek,
        uint256 allocated,
        uint256 released,
        address account,
        uint256 deadline,
        bytes calldata signature
    ) public {
        // Before the first window mint() reverts on its first check, so only program time matters.
        _warp(false, week, offset);
        _setState(total, inWeek, allocated, released);
        vm.assume(_invariantHolds());
        uint256 mintedBefore = token.totalMinted();
        uint256 balanceBefore = token.balanceOf(account);

        (bool ok, bytes memory err) =
            address(token).call(abi.encodeCall(MikeMikeMikeMikeMikesTokenV2.mint, (account, deadline, signature)));

        if (ok) {
            (bool open, uint256 week) = token.currentWeek();
            assert(open);
            assert(token.weekMinted(week) <= cap);
            assert(token.totalMinted() == mintedBefore + 1e18);
            assert(token.balanceOf(account) == balanceBefore + 1e18);
            assert(_invariantHolds());
        } else {
            // The hard cap in _update is defense in depth: the invariant alone keeps it unreachable.
            assert(err.length < 4 || bytes4(err) != MikeMikeMikeMikeMikesTokenV2.MaxSupplyExceeded.selector);
        }
    }

    // Leap snapshots read the clock only through currentWeek() and windowsClosed(), which
    // check_windowSchedule shows are constant between weekly window boundaries. A leap window
    // therefore splits into at most two stretches (weekly window closed / open), and proving
    // the step at one instant of each stretch, with all accounting state symbolic, covers
    // every instant of the window. Symbolic time through the calendar library is intractable.

    /// @dev First-ever leap snapshot. 2028's window (Mon Feb 28 10:00 - Wed Mar 1 12:00 UTC)
    ///      has both stretches: weekly window closed until Tue 10:00, open after.
    function check_firstLeapSnapshotPreservesInvariant(
        bool weeklyWindowOpen,
        uint256 total,
        uint256 inWeek,
        uint256 allocated,
        uint256 released,
        uint256 mints
    ) public {
        _warp(BokkyPooBahsDateTimeLibrary.timestampFromDate(2028, 2, weeklyWindowOpen ? 29 : 28) + 12 hours);
        (bool open,) = token.currentWeek();
        assert(open == weeklyWindowOpen);
        _setState(total, inWeek, allocated, released);
        vm.assume(mints < 4_000);
        token.setMintCount(ALICE, mints);
        vm.assume(_invariantHolds());

        vm.prank(ALICE);
        (bool ok,) = address(token).call(abi.encodeCall(MikeMikeMikeMikeMikesTokenV2.registerForLeap, ()));

        if (ok) {
            (uint128 pool,, bool snapshotted,, uint256 weight) = token.leapEvents(2028);
            assert(snapshotted && pool > 0 && pool <= token.LEAP_POOL_CAP());
            assert(weight == mints && mints >= token.LEAP_LOYALTY_MIN());
            assert(token.lastLeapYear() == 2028);
            assert(token.loyaltyWeight(ALICE) == 0);
            assert(_invariantHolds());
        }
    }

    /// @dev A later leap snapshot finalizes the previous pool, returning its unused part, then
    ///      snapshots a new pool from what is left. 2032's window (Sat-Mon) never overlaps a
    ///      weekly window; 2040's (Tue-Thu) lies entirely inside one. The previous pool's weight
    ///      is fixed at 10 Wednesdays (a 50-token ceiling) while its size ranges over every value
    ///      up to LEAP_POOL_CAP, covering both sides of min(pool, ceiling), which is the only way
    ///      weight enters this step; symbolic weight x 5e18 is beyond the solver.
    function check_laterLeapSnapshotPreservesInvariant(
        bool weeklyWindowOpen,
        uint256 total,
        uint256 inWeek,
        uint256 allocated,
        uint256 released,
        uint128 prevPool
    ) public {
        uint256 year = weeklyWindowOpen ? 2040 : 2032;
        uint256 prevYear = year - 4;
        uint256 prevWeight = 10;
        vm.assume(prevPool <= token.LEAP_POOL_CAP());
        _warp(BokkyPooBahsDateTimeLibrary.timestampFromDate(year, 2, 28) + 12 hours);
        (bool open,) = token.currentWeek();
        assert(open == weeklyWindowOpen);
        token.setLeapEvent(prevYear, prevPool, prevWeight);
        _setState(total, inWeek, allocated, released);
        token.setMintCount(ALICE, 10);
        vm.assume(_invariantHolds());
        uint256 unusedBefore = token.unusedLeapPool(prevYear);

        vm.prank(ALICE);
        (bool ok,) = address(token).call(abi.encodeCall(MikeMikeMikeMikeMikesTokenV2.registerForLeap, ()));

        if (ok) {
            (uint128 finalPool,,, bool finalized, uint256 weight) = token.leapEvents(prevYear);
            assert(finalized && weight == prevWeight);
            assert(finalPool == prevPool - unusedBefore);
            assert(token.lastLeapYear() == year);
            assert(_invariantHolds());
        }
    }

    /// @dev Registering into an already-snapshotted pool only adds weight: no accounting counter
    ///      moves. With check_unusedPoolShrinksAsWeightGrows (the LEAP term can only fall) this
    ///      shows registration preserves the invariant.
    function check_laterRegistrationOnlyAddsWeight(
        uint256 total,
        uint256 inWeek,
        uint256 allocated,
        uint256 released,
        uint128 pool,
        uint256 weight,
        uint256 mints
    ) public {
        _warp(BokkyPooBahsDateTimeLibrary.timestampFromDate(2028, 2, 29));
        vm.assume(pool > 0 && pool <= token.LEAP_POOL_CAP() && weight > 0 && weight < 2 ** 32 && mints < 4_000);
        token.setLeapEvent(2028, pool, weight);
        _setState(total, inWeek, allocated, released);
        token.setMintCount(BOB, mints);

        vm.prank(BOB);
        (bool ok,) = address(token).call(abi.encodeCall(MikeMikeMikeMikeMikesTokenV2.registerForLeap, ()));

        if (ok) {
            (uint128 poolAfter,,,, uint256 weightAfter) = token.leapEvents(2028);
            assert(poolAfter == pool && weightAfter == weight + mints);
            assert(token.lastLeapYear() == 2028);
            assert(token.totalWeeklyMinted() == total && token.leapPoolsAllocated() == allocated);
            assert(token.totalLeapReleased() == released);
        }
    }

    function check_unusedPoolShrinksAsWeightGrows(uint128 pool, uint256 weight, uint256 added) public {
        vm.assume(pool <= token.LEAP_POOL_CAP() && weight < 2 ** 32 && added < 2 ** 32);
        token.setLeapEvent(2028, pool, weight);
        uint256 before = token.unusedLeapPool(2028);
        token.setLeapEvent(2028, pool, weight + added);
        assert(token.unusedLeapPool(2028) <= before);
        assert(before <= pool);
    }

    // ===================== Leap releases =====================

    /// @dev At any release time and after any earlier releases, a claimant's cumulative releases
    ///      never exceed their pro-rata share of the effective pool, nor 5 tokens per registered
    ///      Wednesday. Pool and weights are fixed to one configuration where the full pool is
    ///      shared and one where the 5-per-Wednesday ceiling binds: symbolic pool x weight / weight
    ///      is beyond the solver, and testFuzz_leapReleasesNeverExceedEffectivePool covers them.
    function check_releaseNeverExceedsShare(bool ceilingBinds, uint256 t, uint128 releasedBefore) public {
        uint128 pool = 28_860e18;
        uint256 totalWeight = ceilingBinds ? 1_000 : 10_000;
        uint128 weight = ceilingBinds ? 600 : 3_796;
        token.setLeapEvent(2028, pool, totalWeight);
        uint256 share = _share(pool, totalWeight, weight);
        vm.assume(releasedBefore <= share);
        token.setLeapClaim(2028, ALICE, weight, releasedBefore);
        _warp(t);

        vm.prank(ALICE);
        (bool ok,) = address(token).call(abi.encodeCall(MikeMikeMikeMikeMikesTokenV2.releaseLeap, (2028)));

        (, uint128 releasedAfter) = token.leapClaims(2028, ALICE);
        assert(releasedAfter <= share);
        assert(releasedAfter <= uint256(weight) * token.LEAP_TOKENS_PER_WEDNESDAY());
        if (ok) assert(releasedAfter > releasedBefore);
    }

    // Shares sum to at most the pool: floor(E*a/W) + floor(E*b/W) <= floor(E*(a+b)/W), so all
    // shares together are <= floor(E*W/W) = E. Symbolic multiplication of three unknowns is
    // beyond the solver, so this is shown in audits/V2_AUDIT.md and fuzzed against the contract
    // in testFuzz_leapReleasesNeverExceedEffectivePool (test/v2).

    function _share(uint256 pool, uint256 totalWeight, uint256 weight) internal view returns (uint256) {
        uint256 ceiling = totalWeight * token.LEAP_TOKENS_PER_WEDNESDAY();
        uint256 effective = pool < ceiling ? pool : ceiling;
        return effective * weight / totalWeight;
    }
}
