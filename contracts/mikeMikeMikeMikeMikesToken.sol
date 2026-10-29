// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./dateTime/BokkyPooBahsDateTimeLibrary.sol";

/// @notice User has already minted their weekly token
error AlreadyMinted();
/// @notice Minting is only allowed on Wednesdays or leap day
error HumpdayOnly();
/// @notice User exceeded leap day mint limit (5 tokens max)
error LeapLimitExceeded();
/// @notice Weekly mint cap exceeded (555.555 tokens max)
error WeeklyLimitExceeded();

contract MikeMikeMikeMikeMikesToken is ERC20, Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ===================== Constants =====================
    /// @notice Weekly Wednesday mint cap: 555.555 tokens (18 decimals)
    uint256 public constant HUMP_DAY_LIMIT = 555_555 * 10**15;
    /// @notice Leap day mint limit: 5 tokens max per user on February 29
    uint256 public constant LEAP_MINT_LIMIT = 5 * 10**18;
    /// @notice Regular Wednesday mint: 1 token per user per week
    uint256 public constant REGULAR_MINT_LIMIT = 1 * 10**18;
    
    /// @notice Earliest timezone offset in hours: UTC-12
    ///         Used to extend Wednesday detection backward to catch earliest Wednesdays globally
    uint256 private constant EARLIEST_TZ_HOUR = 12;
    /// @notice Latest timezone offset in hours: UTC+14
    ///         Used to extend Wednesday detection forward to catch latest Wednesdays globally
    uint256 private constant LATEST_TZ_HOUR = 14;
    /// @notice Leap day extended window in hours: 18
    ///         Provides 12-hour coverage before and after Feb 29 for global participation
    uint256 private constant LEAP_DAY_BUFFER_HOURS = 18;
    
    /// @notice Timelock delay for pause operations: 48 hours
    ///         Prevents instant contract freezing and allows users time to withdraw
    uint256 public constant PAUSE_DELAY = 48 hours;

    // ===================== State Variables =====================
    /// @dev Tracks weekly Wednesday minting state
    ///      - minted: Total tokens minted on current Wednesday (capped at 555.555)
    ///      - lastTimestamp: Block timestamp when weekly counter was reset
    ///      - resetBlock: Day offset (block.timestamp / 1 days) of last reset for idempotency
    struct HumpdayState {
        uint256 minted;
        uint256 lastTimestamp;
        uint256 resetBlock;
    }
    /// @notice Current weekly minting state (reset every Wednesday)
    HumpdayState public humpdayState;
    
    /// @notice Per-user record of the amount minted in their most recent mint
    ///         - Regular Wednesday: REGULAR_MINT_LIMIT after a regular mint
    ///         - Leap day: LEAP_MINT_LIMIT after a leap-day mint
    ///         @dev Informational only; eligibility is gated by userMintWeek /
    ///              userLeapYearMinted below, not by this value.
    mapping(address => uint256) public userMinted;

    /// @notice Hump-week anchor (see currentHumpWeekAnchor()) of the last week
    ///         each user claimed a regular Wednesday mint in
    ///         @dev A new anchor value each week allows minting again; also set
    ///              by a leap-day mint that overlaps a humpday window, so a user
    ///              cannot claim both the leap and regular reward in one week.
    mapping(address => uint256) public userMintWeek;

    /// @notice Tracks the leap year each user last minted on (for resetting per leap year)
    ///         When a new leap year arrives (4 years later), users can mint again
    mapping(address => uint256) public userLeapYearMinted;
    
    /// @notice Bootstrap mint flag - prevents duplicate owner minting
    ///         true if owner has already called ownerMint() once, false otherwise
    bool public ownerMinted;
    
    /// @notice Timestamp when requested pause becomes effective (0 if no pending pause)
    ///         Allows 48-hour delay for users to withdraw before emergency pause takes effect
    uint256 public pauseScheduledTime;
    
    /// @notice Timestamp when requested unpause becomes effective (0 if no pending unpause)
    ///         Allows verification of timelock delay between pause request and execution
    uint256 public unpauseScheduledTime;

    // ===================== Events =====================
    event TokensMinted(address indexed user, uint256 amount, bool isLeapDay);
    event HumpdayReset(uint256 newBlock);
    event OwnerMinted(address indexed owner, uint256 amount);
    event HumpdayStateUpdate(uint256 minted, uint256 lastTimestamp, uint256 resetBlock);
    event PauseScheduled(uint256 scheduledTime);
    event PauseCanceled();
    event PauseExecuted(uint256 executionTime);
    event UnpauseScheduled(uint256 scheduledTime);
    event UnpauseCanceled();
    event UnpauseExecuted(uint256 executionTime);
    event TokensBurned(address indexed user, uint256 amount);
    event TokenRecovered(address indexed token, address indexed to, uint256 amount);

    // ===================== Constructor =====================
    /// @notice Initializes MMMMM token with name, symbol, and ownership
    constructor() ERC20("MikeMikeMikeMikeMikesToken Classic", "MMMMMC") Ownable(msg.sender) {}

    // ===================== Owner Functions =====================
    /// @notice Schedules a pause operation with 48-hour timelock
    /// @dev Prevents instant contract freezing and allows users 48 hours to withdraw
    ///      Can only be called by owner, overwrites previous pause requests
    ///      Emits PauseScheduled event with scheduled execution time
    function requestPause() external onlyOwner {
        uint256 scheduledTime = block.timestamp + PAUSE_DELAY;
        pauseScheduledTime = scheduledTime;
        emit PauseScheduled(scheduledTime);
    }

    /// @notice Cancels a pending pause request
    /// @dev Only callable by owner before the scheduled pause time
    ///      Emits PauseCanceled event
    function cancelPauseRequest() external onlyOwner {
        pauseScheduledTime = 0;
        emit PauseCanceled();
    }

    /// @notice Executes a scheduled pause after 48-hour delay has passed
    /// @dev Callable by anyone after scheduled time is reached
    ///      Resets pauseScheduledTime after execution
    ///      Emits PauseExecuted event
    function executePause() external {
        require(pauseScheduledTime != 0, "No pause scheduled");
        require(block.timestamp >= pauseScheduledTime, "Pause delay not yet reached");
        
        pauseScheduledTime = 0;
        _pause();
        emit PauseExecuted(block.timestamp);
    }

    /// @notice Schedules an unpause operation with 48-hour timelock
    /// @dev Maintains consistent 48-hour delay for state transitions
    ///      Can only be called by owner, overwrites previous unpause requests
    ///      Emits UnpauseScheduled event with scheduled execution time
    function requestUnpause() external onlyOwner {
        uint256 scheduledTime = block.timestamp + PAUSE_DELAY;
        unpauseScheduledTime = scheduledTime;
        emit UnpauseScheduled(scheduledTime);
    }

    /// @notice Cancels a pending unpause request
    /// @dev Only callable by owner before the scheduled unpause time
    ///      Emits UnpauseCanceled event
    function cancelUnpauseRequest() external onlyOwner {
        unpauseScheduledTime = 0;
        emit UnpauseCanceled();
    }

    /// @notice Executes a scheduled unpause after 48-hour delay has passed
    /// @dev Callable by anyone after scheduled time is reached
    ///      Resets unpauseScheduledTime after execution
    ///      Emits UnpauseExecuted event
    function executeUnpause() external {
        require(unpauseScheduledTime != 0, "No unpause scheduled");
        require(block.timestamp >= unpauseScheduledTime, "Unpause delay not yet reached");
        
        unpauseScheduledTime = 0;
        _unpause();
        emit UnpauseExecuted(block.timestamp);
    }
    
    /// @dev Legacy pause function (disabled) - use requestPause() instead
    /// @notice Pausing is now controlled via timelock mechanism
    // REMOVED: Use requestPause() + executeUnpause() for 48-hour timelock pause
    
    /// @dev Legacy unpause function (disabled) - use requestUnpause() instead
    /// @notice Unpausing is now controlled via timelock mechanism
    // REMOVED: Use requestUnpause() + executeUnpause() for 48-hour timelock unpause

    function ownerMint() public onlyOwner nonReentrant whenNotPaused {
        if (ownerMinted) revert AlreadyMinted();
        ownerMinted = true;
        _mint(msg.sender, HUMP_DAY_LIMIT);
        emit OwnerMinted(msg.sender, HUMP_DAY_LIMIT);
    }

    // ===================== Burn & Recovery Functions =====================
    /// @notice Allows any user to burn their own tokens, reducing total supply
    /// @dev Burns tokens from msg.sender, emits TokensBurned event
    ///      No restrictions on amount (can burn any quantity)
    ///      Reduces total supply permanently
    /// @param amount The amount of tokens to burn (in smallest unit, multiply by 10^18 for 18 decimals)
    function burn(uint256 amount) public {
        _burn(msg.sender, amount);
        emit TokensBurned(msg.sender, amount);
    }

    /// @notice Emergency function to recover ERC20 tokens accidentally sent to this contract
    /// @dev Only callable by owner, with safety checks to prevent accidental asset loss
    ///      Does NOT recover MMMMM tokens (prevents owner from stealing user funds)
    ///      Emits TokenRecovered event for audit trail
    /// @param token The ERC20 token contract address to recover from
    /// @param to The recipient address for recovered tokens
    /// @param amount The amount of tokens to recover
    function recoverToken(address token, address to, uint256 amount) external onlyOwner {
        require(token != address(this), "Cannot recover MMMMM tokens");
        require(to != address(0), "Invalid recipient address");
        require(amount > 0, "Amount must be greater than 0");
        
        // SafeERC20 also handles non-standard tokens that don't return a bool
        IERC20(token).safeTransfer(to, amount);
        
        emit TokenRecovered(token, to, amount);
    }

    // ===================== Day Checking =====================
    /// @notice Checks if it's Wednesday anywhere in the world (UTC-12 to UTC+14)
    /// @dev Returns true for:
    ///      - All of Wednesday UTC
    ///      - Tuesday after 12:00 UTC (UTC-12 is Wednesday)
    ///      - Thursday before 14:00 UTC (UTC+14 is still Wednesday)
    function isGlobalHumpday() public view returns (bool) {
        (uint256 hour, uint256 dow) = (
            BokkyPooBahsDateTimeLibrary.getHour(block.timestamp),
            BokkyPooBahsDateTimeLibrary.getDayOfWeek(block.timestamp)
        );
        return (dow == 3) || (dow == 2 && hour >= EARLIEST_TZ_HOUR) || (dow == 4 && hour < LATEST_TZ_HOUR);
    }

    /// @dev Returns current day name (for UI/UX purposes)
    function getDayName() public view returns (string memory) {
        uint256 dayOfWeek = BokkyPooBahsDateTimeLibrary.getDayOfWeek(block.timestamp);
        if (dayOfWeek == 1) return "Monday";
        if (dayOfWeek == 2) return "Tuesday";
        if (dayOfWeek == 3) return "Wednesday";
        if (dayOfWeek == 4) return "Thursday";
        if (dayOfWeek == 5) return "Friday";
        if (dayOfWeek == 6) return "Saturday";
        if (dayOfWeek == 7) return "Sunday";
        return "Unknown";
    }

    /// @notice Checks if current block timestamp is within leap day special event window
    /// @dev Leap day window: Feb 28 18:00 UTC → Mar 1 17:59 UTC (18-hour extended window)
    ///      This 18-hour window ensures global coverage during Feb 29 for leap years.
    ///      Returns true for:
    ///        - February 29 (all times in leap years)
    ///        - February 28 18:00 UTC → Feb 28 23:59 UTC (covers UTC+12 to UTC+14)
    ///        - March 1 00:00 UTC → Mar 1 17:59 UTC (covers UTC-12 to UTC-1)
    /// @return bool True if within leap day window and leap year, false otherwise
    function isGlobalLeapDay() public view returns (bool) {
        (, uint month, uint day) = BokkyPooBahsDateTimeLibrary.timestampToDate(block.timestamp);
        uint256 hour = BokkyPooBahsDateTimeLibrary.getHour(block.timestamp);

        if (!BokkyPooBahsDateTimeLibrary.isLeapYear(block.timestamp)) return false;
        return (month == 2 && day == 29) || 
               (month == 2 && day == 28 && hour >= LEAP_DAY_BUFFER_HOURS) || 
               (month == 3 && day == 1 && hour < LEAP_DAY_BUFFER_HOURS);
    }

    // ===================== Core Minting Logic =====================
    /// @notice Computes a stable identifier for the current hump-week window
    /// @dev isGlobalHumpday() is true across three different UTC calendar days
    ///      (Tuesday afternoon, all Wednesday, Thursday morning) so that every
    ///      timezone sees a Wednesday. This anchors all three to the epoch day
    ///      number of that window's actual Wednesday, so weekly resets and
    ///      per-user gating happen once per week instead of once per UTC day.
    ///      Only meaningful while isGlobalHumpday() is true.
    function currentHumpWeekAnchor() internal view returns (uint256) {
        uint256 currentBlockDay = block.timestamp / 1 days;
        uint256 dow = BokkyPooBahsDateTimeLibrary.getDayOfWeek(block.timestamp);
        if (dow == 2) return currentBlockDay + 1; // Tuesday -> this week's Wednesday
        if (dow == 4) return currentBlockDay - 1; // Thursday -> this week's Wednesday
        return currentBlockDay; // Wednesday itself
    }

    /// @notice Resets weekly minting counters when crossing into a new hump-week
    /// @dev Only resets on Wednesdays (isGlobalHumpday). Tracks by hump-week anchor
    ///      (see currentHumpWeekAnchor) so the cap resets once per week rather than
    ///      once per UTC day within the Tue/Wed/Thu window. Emits HumpdayReset and
    ///      HumpdayStateUpdate events.
    function resetHumpdayLimit() internal {
        if (!isGlobalHumpday()) return;
        uint256 weekAnchor = currentHumpWeekAnchor();
        if (weekAnchor != humpdayState.resetBlock) {
            humpdayState = HumpdayState({
                minted: 0,
                lastTimestamp: block.timestamp,
                resetBlock: weekAnchor
            });
            emit HumpdayReset(weekAnchor);
            emit HumpdayStateUpdate(0, block.timestamp, weekAnchor);
        }
    }

    /// @notice Allows any address (including smart-contract wallets) to mint
    ///         tokens on Wednesdays or leap day (once per period per caller)
    /// @dev Access Control: none beyond the mint-window and per-period checks
    ///      below - callable by EOAs and contracts alike (e.g. Safe, ERC-4337
    ///      smart accounts). Prior versions required tx.origin == msg.sender,
    ///      which blocked all smart-contract-wallet users; that check was
    ///      removed since it did not meaningfully deter Sybil minting (an
    ///      attacker can already mint from many distinct EOAs) while
    ///      permanently excluding legitimate smart-account users.
    ///      Revert Conditions:
    ///        - HumpdayOnly: Not Wednesday and not leap day
    ///        - AlreadyMinted: Caller already minted this hump-week
    ///        - LeapLimitExceeded: Leap day and caller exceeded 5 token limit
    ///        - WeeklyLimitExceeded: Regular Wednesday and 555.555 weekly cap exceeded
    ///      Minting Logic:
    ///        - Leap Day (Feb 29, ±18hrs): 5 tokens max per caller, no global cap.
    ///          Independent of Wednesday - leap day is checked even when it falls
    ///          on a day isGlobalHumpday() would otherwise reject.
    ///        - Regular Wednesday: 1 token per caller, resets every hump-week,
    ///          555.555 tokens weekly cap
    ///      Protection: nonReentrant (prevents reentrancy attacks), whenNotPaused (respects pause state)
    ///      Events: TokensMinted (amount, isLeapDay flag)
    function humpdayMint() public nonReentrant whenNotPaused {
        bool leapDay = isGlobalLeapDay();
        bool humpday = isGlobalHumpday();
        if (!humpday && !leapDay) revert HumpdayOnly();
        resetHumpdayLimit();

        if (leapDay) {
            // Leap Day: 5 tokens max per user, NO TOTAL CAP, resets every leap year
            (uint year, , ) = BokkyPooBahsDateTimeLibrary.timestampToDate(block.timestamp);

            // Reset if user last minted in a different leap year (allows minting on every leap year)
            if (userLeapYearMinted[msg.sender] != year) {
                userMinted[msg.sender] = 0;
                userLeapYearMinted[msg.sender] = year;
            }

            if (userMinted[msg.sender] >= LEAP_MINT_LIMIT) {
                revert LeapLimitExceeded();
            }
            userMinted[msg.sender] = LEAP_MINT_LIMIT;
            if (humpday) {
                // Leap day overlaps this week's Wednesday window: also mark the
                // week used so this address can't claim the regular mint too.
                userMintWeek[msg.sender] = currentHumpWeekAnchor();
            }
            _mint(msg.sender, LEAP_MINT_LIMIT);
            emit TokensMinted(msg.sender, LEAP_MINT_LIMIT, true);
        } else {
            // Normal Wednesday: 1 token per user per hump-week, 555.555 weekly cap
            uint256 weekAnchor = currentHumpWeekAnchor();
            if (userMintWeek[msg.sender] == weekAnchor) revert AlreadyMinted();
            if (humpdayState.minted + REGULAR_MINT_LIMIT > HUMP_DAY_LIMIT) {
                revert WeeklyLimitExceeded();
            }
            userMintWeek[msg.sender] = weekAnchor;
            userMinted[msg.sender] = REGULAR_MINT_LIMIT;
            humpdayState.minted += REGULAR_MINT_LIMIT;
            _mint(msg.sender, REGULAR_MINT_LIMIT);
            emit TokensMinted(msg.sender, REGULAR_MINT_LIMIT, false);
        }
    }

    // ===================== Utility =====================
    function version() public pure returns (string memory) {
        return "1.6.1"; // Renamed to Classic / MMMMMC so it never shares V2's MMMMM identity
    }
}