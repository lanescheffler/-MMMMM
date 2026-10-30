// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {OwnerVesting} from "./OwnerVesting.sol";
import {BokkyPooBahsDateTimeLibrary} from "../dateTime/BokkyPooBahsDateTimeLibrary.sol";

/// @title MMMMM v2
/// @notice One token per address per Wednesday, gated by a signed authorization,
///         for exactly 3,796 Wednesdays (52 x 73). Unclaimed weekly allocation
///         rolls into a leap-day jubilee shared pro-rata among loyal minters.
/// @dev Core invariant: totalMinted() <= OWNER_ALLOCATION + WEEKLY_CAP * windowsOpened()
///      <= MAX_SUPPLY. Leap pools only ever reuse capacity from already-closed weeks.
contract MikeMikeMikeMikeMikesTokenV2 is ERC20, ERC20Burnable, Ownable2Step, Pausable, EIP712 {
    using SafeERC20 for IERC20;

    // ===================== Supply =====================
    uint256 public constant MINT_AMOUNT = 1e18;
    uint256 public constant WEEKLY_CAP = 555e18;
    uint256 public constant LIFETIME_WEEKS = 3_796; // 52 Wednesdays x 73 years
    uint256 public constant OWNER_ALLOCATION = 555_555e15; // 555.555 tokens
    uint256 public constant MAX_SUPPLY = OWNER_ALLOCATION + WEEKLY_CAP * LIFETIME_WEEKS;

    // ===================== Leap jubilee =====================
    uint256 public constant LEAP_POOL_CAP = 28_860e18; // one year of weekly issuance
    uint256 public constant LEAP_LOYALTY_MIN = 10;
    /// @notice Per-registrant ceiling: at most this many tokens per Wednesday minted since the last leap.
    uint256 public constant LEAP_TOKENS_PER_WEDNESDAY = 5e18;
    uint256 public constant LEAP_STREAM_DURATION = 52 weeks;

    // ===================== Owner vesting =====================
    uint256 public constant VESTING_DELAY = 182 days;
    uint256 public constant VESTING_DURATION = 730 days;

    // ===================== Time windows =====================
    uint256 private constant WEEK = 7 days;
    /// @dev "Wednesday somewhere on Earth": Tue 10:00 UTC (UTC+14 midnight) to Thu 12:00 UTC (UTC-12 midnight).
    uint256 private constant WINDOW_LENGTH = 50 hours;
    /// @dev Opening of the first-ever window: Tue 1970-01-06 10:00 UTC.
    uint256 private constant WINDOW_EPOCH = 468_000;
    /// @dev "Feb 29 somewhere on Earth": Feb 28 10:00 UTC to Mar 1 12:00 UTC.
    uint256 private constant LEAP_OPEN_OFFSET = 14 hours;
    uint256 private constant LEAP_CLOSE_OFFSET = 36 hours;

    bytes32 public constant MINT_TYPEHASH = keccak256("MintAuthorization(address account,uint256 week,uint256 deadline)");

    /// @notice Opening time of program week 0: the first window opening at or after deployment.
    // slither-disable-next-line naming-convention -- immutable kept in caps like the other schedule constants
    uint256 public immutable PROGRAM_START;
    /// @notice Vesting contract holding the owner allocation.
    address public immutable ownerVesting;

    /// @notice Key whose EIP-712 signatures authorize weekly mints.
    address public mintSigner;

    uint256 public totalWeeklyMinted;
    uint256 public totalLeapReleased;
    /// @notice Budget reserved by leap pools. A pool's unused portion is returned when
    ///         the next leap is snapshotted.
    uint256 public leapPoolsAllocated;
    /// @notice Most recent leap year with a snapshotted pool.
    uint256 public lastLeapYear;

    mapping(uint256 week => uint256) public weekMinted;
    mapping(address => uint256) public mintCount;
    mapping(address => uint256) public mintCountAtLastLeap;
    mapping(address => uint256) private _lastMintWeekPlusOne;

    struct LeapEvent {
        uint128 pool;
        uint64 closesAt;
        bool snapshotted;
        bool finalized;
        uint256 totalWeight;
    }

    struct LeapClaim {
        uint128 weight;
        uint128 released;
    }

    mapping(uint256 year => LeapEvent) public leapEvents;
    mapping(uint256 year => mapping(address => LeapClaim)) public leapClaims;

    event WeeklyMint(address indexed account, uint256 indexed week);
    event LeapPoolSnapshotted(uint256 indexed year, uint256 pool);
    event LeapPoolFinalized(uint256 indexed year, uint256 effectivePool, uint256 returnedToBudget);
    event LeapRegistered(address indexed account, uint256 indexed year, uint256 weight);
    event LeapReleased(address indexed account, uint256 indexed year, uint256 amount);
    event MintSignerUpdated(address indexed previousSigner, address indexed newSigner);
    event TokenRecovered(address indexed token, address indexed to, uint256 amount);

    error ZeroAddress();
    error MintWindowClosed();
    error AuthorizationExpired();
    error InvalidAuthorization();
    error AlreadyMintedThisWeek();
    error WeeklyCapReached();
    error LeapWindowClosed();
    error AlreadyRegistered();
    error InsufficientLoyalty();
    error NothingToRelease();
    error InvalidAmount();
    error RenounceDisabled();
    error EmptyLeapPool();
    error MaxSupplyExceeded();

    constructor(address initialOwner, address initialMintSigner, address vestingBeneficiary)
        ERC20("MikeMikeMikeMikeMikesToken", "MMMMM")
        Ownable(initialOwner)
        EIP712("MikeMikeMikeMikeMikesToken", "2")
    {
        if (initialMintSigner == address(0) || vestingBeneficiary == address(0)) revert ZeroAddress();

        // slither-disable-next-line divide-before-multiply -- intentional ceil to the next window boundary
        uint256 k = block.timestamp <= WINDOW_EPOCH ? 0 : (block.timestamp - WINDOW_EPOCH + WEEK - 1) / WEEK;
        PROGRAM_START = WINDOW_EPOCH + k * WEEK;

        mintSigner = initialMintSigner;
        emit MintSignerUpdated(address(0), initialMintSigner);

        OwnerVesting vesting = new OwnerVesting(
            vestingBeneficiary, uint64(block.timestamp + VESTING_DELAY), uint64(VESTING_DURATION)
        );
        ownerVesting = address(vesting);
        _mint(address(vesting), OWNER_ALLOCATION);
    }

    // ===================== Weekly mint =====================

    /// @notice Mints one token to `account` for the current week. Anyone may submit;
    ///         tokens always go to the authorized account.
    function mint(address account, uint256 deadline, bytes calldata signature) external whenNotPaused {
        (bool open, uint256 week) = currentWeek();
        if (!open) revert MintWindowClosed();
        if (block.timestamp > deadline) revert AuthorizationExpired();

        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(MINT_TYPEHASH, account, week, deadline)));
        // slither-disable-next-line unused-return -- errArg is diagnostic only; err and recovered are both checked
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecoverCalldata(digest, signature);
        if (err != ECDSA.RecoverError.NoError || recovered != mintSigner) revert InvalidAuthorization();

        // slither-disable-next-line incorrect-equality -- compares week ids, not balances
        if (_lastMintWeekPlusOne[account] == week + 1) revert AlreadyMintedThisWeek();
        if (weekMinted[week] + MINT_AMOUNT > WEEKLY_CAP) revert WeeklyCapReached();

        _lastMintWeekPlusOne[account] = week + 1;
        mintCount[account] += 1;
        weekMinted[week] += MINT_AMOUNT;
        totalWeeklyMinted += MINT_AMOUNT;

        _mint(account, MINT_AMOUNT);
        emit WeeklyMint(account, week);
    }

    // ===================== Leap jubilee =====================

    /// @notice Registers the caller for the current leap pool, weighted by Wednesday
    ///         mints since their last leap registration.
    function registerForLeap() external whenNotPaused {
        (bool open, uint256 year) = currentLeapWindow();
        if (!open) revert LeapWindowClosed();

        LeapEvent storage e = leapEvents[year];
        if (!e.snapshotted) {
            _finalizeLeap(lastLeapYear);
            uint256 pool = _leapPoolAvailable(0);
            // An empty pool would reset every registrant's loyalty for nothing; their
            // weight carries over to the next leap instead.
            // slither-disable-next-line incorrect-equality -- zero check on a computed pool, not a balance
            if (pool == 0) revert EmptyLeapPool();
            lastLeapYear = year;
            e.pool = uint128(pool);
            e.closesAt = uint64(BokkyPooBahsDateTimeLibrary.timestampFromDate(year, 2, 29) + LEAP_CLOSE_OFFSET);
            e.snapshotted = true;
            leapPoolsAllocated += pool;
            emit LeapPoolSnapshotted(year, pool);
        }

        LeapClaim storage c = leapClaims[year][msg.sender];
        if (c.weight != 0) revert AlreadyRegistered();

        uint256 weight = mintCount[msg.sender] - mintCountAtLastLeap[msg.sender];
        if (weight < LEAP_LOYALTY_MIN) revert InsufficientLoyalty();

        mintCountAtLastLeap[msg.sender] = mintCount[msg.sender];
        c.weight = uint128(weight);
        e.totalWeight += weight;
        emit LeapRegistered(msg.sender, year, weight);
    }

    /// @notice Mints the caller's vested share of a finalized leap pool.
    function releaseLeap(uint256 year) external whenNotPaused {
        uint256 amount = leapReleasable(msg.sender, year);
        // slither-disable-next-line incorrect-equality -- zero check on a computed entitlement, not a balance
        if (amount == 0) revert NothingToRelease();

        leapClaims[year][msg.sender].released += uint128(amount);
        totalLeapReleased += amount;
        _mint(msg.sender, amount);
        emit LeapReleased(msg.sender, year, amount);
    }

    // ===================== Owner =====================

    function setMintSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert ZeroAddress();
        emit MintSignerUpdated(mintSigner, newSigner);
        mintSigner = newSigner;
    }

    /// @notice Immediately pauses minting, leap registration and leap releases.
    ///         Transfers and burns are never paused.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Recovers ERC20 tokens, including MMMMM, sent to this contract by mistake.
    ///         The contract never holds anyone's MMMMM by design (mints go straight to
    ///         accounts and the owner allocation sits in OwnerVesting), so any balance
    ///         here is a mistaken transfer.
    function recoverToken(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        IERC20(token).safeTransfer(to, amount);
        emit TokenRecovered(token, to, amount);
    }

    /// @dev Disabled: signer rotation and pausing must always remain possible.
    function renounceOwnership() public view override onlyOwner {
        revert RenounceDisabled();
    }

    // ===================== Views =====================

    /// @notice Whether a weekly window is open, and the program week index.
    function currentWeek() public view returns (bool open, uint256 week) {
        if (block.timestamp < PROGRAM_START) return (false, 0);
        uint256 elapsed = block.timestamp - PROGRAM_START;
        week = elapsed / WEEK;
        // slither-disable-next-line weak-prng -- calendar arithmetic, not randomness
        open = week < LIFETIME_WEEKS && elapsed % WEEK < WINDOW_LENGTH;
    }

    /// @notice Whether a leap registration window is open, and its calendar year.
    function currentLeapWindow() public view returns (bool open, uint256 year) {
        (uint256 y, uint256 m, uint256 d) = BokkyPooBahsDateTimeLibrary.timestampToDate(block.timestamp);
        // slither-disable-next-line incorrect-equality -- compares calendar fields, not balances
        if (!((m == 2 && d >= 28) || (m == 3 && d == 1)) || !_isLeapYear(y)) return (false, y);
        uint256 feb29 = BokkyPooBahsDateTimeLibrary.timestampFromDate(y, 2, 29);
        open = block.timestamp >= feb29 - LEAP_OPEN_OFFSET && block.timestamp < feb29 + LEAP_CLOSE_OFFSET
            && block.timestamp < programEnd();
        year = y;
    }

    /// @notice Whether `account` could mint right now, given a valid authorization.
    function canMint(address account) external view returns (bool) {
        (bool open, uint256 week) = currentWeek();
        return open && !paused() && _lastMintWeekPlusOne[account] != week + 1
            && weekMinted[week] + MINT_AMOUNT <= WEEKLY_CAP;
    }

    /// @notice Tokens still mintable in the current week's window (zero while paused).
    function weeklyRemaining() external view returns (uint256) {
        (bool open, uint256 week) = currentWeek();
        return open && !paused() ? WEEKLY_CAP - weekMinted[week] : 0;
    }

    /// @notice This calendar year's leap pool: the snapshotted pool once registration has
    ///         started, otherwise what a snapshot taken now would receive. Registrants
    ///         share at most LEAP_TOKENS_PER_WEDNESDAY per Wednesday of weight from it.
    function currentLeapPool() external view returns (uint256) {
        (, uint256 year) = currentLeapWindow();
        LeapEvent storage e = leapEvents[year];
        if (e.snapshotted) return e.pool;
        return _leapPoolAvailable(_unusedLeapPool(lastLeapYear));
    }

    /// @notice Wednesday mints since the account's last leap registration.
    function loyaltyWeight(address account) external view returns (uint256) {
        return mintCount[account] - mintCountAtLastLeap[account];
    }

    /// @notice Amount of `account`'s leap share for `year` that can be released now.
    function leapReleasable(address account, uint256 year) public view returns (uint256) {
        LeapEvent storage e = leapEvents[year];
        if (!e.snapshotted || block.timestamp < e.closesAt) return 0;
        LeapClaim storage c = leapClaims[year][account];
        if (c.weight == 0) return 0;

        // slither-disable-next-line divide-before-multiply -- rounds down by at most a few wei; never over-releases
        uint256 share = _effectivePool(e) * c.weight / e.totalWeight;
        uint256 elapsed = block.timestamp - e.closesAt;
        uint256 vested = elapsed >= LEAP_STREAM_DURATION ? share : share * elapsed / LEAP_STREAM_DURATION;
        return vested - c.released;
    }

    /// @notice Number of weekly windows that have opened so far (capped at LIFETIME_WEEKS).
    function windowsOpened() public view returns (uint256) {
        if (block.timestamp < PROGRAM_START) return 0;
        uint256 n = (block.timestamp - PROGRAM_START) / WEEK + 1;
        return n < LIFETIME_WEEKS ? n : LIFETIME_WEEKS;
    }

    /// @notice Number of weekly windows that have fully closed so far (capped at LIFETIME_WEEKS).
    function windowsClosed() public view returns (uint256) {
        if (block.timestamp < PROGRAM_START + WINDOW_LENGTH) return 0;
        uint256 n = (block.timestamp - PROGRAM_START - WINDOW_LENGTH) / WEEK + 1;
        return n < LIFETIME_WEEKS ? n : LIFETIME_WEEKS;
    }

    /// @notice Cumulative tokens ever minted. Burns do not reduce it.
    function totalMinted() public view returns (uint256) {
        return OWNER_ALLOCATION + totalWeeklyMinted + totalLeapReleased;
    }

    function programEnd() public view returns (uint256) {
        return PROGRAM_START + LIFETIME_WEEKS * WEEK;
    }

    function version() external pure returns (string memory) {
        return "2.1.0";
    }

    // ===================== Internal =====================

    /// @dev Defense in depth: the accounting already bounds every mint, and this makes
    ///      MAX_SUPPLY a hard on-chain ceiling regardless.
    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from == address(0) && totalMinted() > MAX_SUPPLY) revert MaxSupplyExceeded();
    }

    /// @dev Unclaimed capacity from fully-closed weeks not already reserved by an
    ///      earlier leap pool, capped at LEAP_POOL_CAP. `returning` is reserved budget
    ///      about to be released by finalizing the previous pool.
    function _leapPoolAvailable(uint256 returning) internal view returns (uint256) {
        uint256 mintedInClosed = totalWeeklyMinted;
        (bool open, uint256 week) = currentWeek();
        if (open) mintedInClosed -= weekMinted[week];
        uint256 unclaimed = windowsClosed() * WEEKLY_CAP - mintedInClosed - (leapPoolsAllocated - returning);
        return unclaimed < LEAP_POOL_CAP ? unclaimed : LEAP_POOL_CAP;
    }

    /// @dev Portion of a not-yet-finalized pool that no registrant can ever receive.
    function _unusedLeapPool(uint256 year) internal view returns (uint256) {
        if (year == 0) return 0;
        LeapEvent storage e = leapEvents[year];
        return e.pool - _effectivePool(e);
    }

    /// @dev Caps the pool so no registrant receives more than LEAP_TOKENS_PER_WEDNESDAY
    ///      per Wednesday of weight. Only called on snapshotted events (totalWeight > 0).
    function _effectivePool(LeapEvent storage e) internal view returns (uint256) {
        uint256 ceiling = e.totalWeight * LEAP_TOKENS_PER_WEDNESDAY;
        return e.pool < ceiling ? e.pool : ceiling;
    }

    /// @dev Returns a past pool's unused portion to the budget so it rolls forward.
    ///      Each leap is finalized exactly once: when the following leap is snapshotted.
    function _finalizeLeap(uint256 year) internal {
        if (year == 0) return;
        LeapEvent storage e = leapEvents[year];
        uint256 returned = _unusedLeapPool(year);
        uint256 effective = e.pool - returned;
        leapPoolsAllocated -= returned;
        e.pool = uint128(effective);
        e.finalized = true;
        emit LeapPoolFinalized(year, effective, returned);
    }

    function _isLeapYear(uint256 y) internal pure returns (bool) {
        // slither-disable-next-line weak-prng,incorrect-equality -- Gregorian leap-year rule, not randomness
        return (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    }
}
