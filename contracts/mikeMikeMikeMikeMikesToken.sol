// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/security/Pausable.sol";
import "./dateTime/BokkyPooBahsDateTimeLibrary.sol";

error OnlyEOA();
error AlreadyMinted();
error HumpdayOnly();
error LeapLimitExceeded();
error WeeklyLimitExceeded();

contract MikeMikeMikeMikeMikesToken is ERC20, Ownable, Pausable, ReentrancyGuard {
    // ===================== Constants =====================
    uint256 public constant HUMP_DAY_LIMIT = 555_555 * 10**15; // 555.555 tokens (18 decimals)
    uint256 public constant LEAP_MINT_LIMIT = 5 * 10**18;      // 5 tokens on leap day
    uint256 public constant REGULAR_MINT_LIMIT = 1 * 10**18;    // 1 token normally

    // ===================== State Variables =====================
    struct HumpdayState {
        uint256 minted;
        uint256 lastTimestamp;
        uint256 resetBlock;
    }
    HumpdayState public humpdayState;
    
    mapping(address => uint256) public userMinted;
    bool public ownerMinted;

    // ===================== Events =====================
    event TokensMinted(address indexed user, uint256 amount, bool isLeapDay);
    event HumpdayReset(uint256 newBlock);
    event OwnerMinted(address indexed owner, uint256 amount);
    event HumpdayStateUpdate(uint256 minted, uint256 lastTimestamp, uint256 resetBlock);

    // ===================== Constructor =====================
    constructor() ERC20("MikeMikeMikeMikeMikesToken", "MMMMM") Ownable(msg.sender) {}

    // ===================== Owner Functions =====================
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function ownerMint() public onlyOwner nonReentrant whenNotPaused {
        if (ownerMinted) revert AlreadyMinted();
        ownerMinted = true;
        _mint(msg.sender, HUMP_DAY_LIMIT);
        emit OwnerMinted(msg.sender, HUMP_DAY_LIMIT);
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
        return (dow == 3) || (dow == 2 && hour >= 12) || (dow == 4 && hour < 14);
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

    /// @notice Checks for leap day with 18-hour window
    /// @dev Returns true for:
    ///      - Feb 29
    ///      - Feb 28 18:00 UTC → Feb 28 23:59 UTC
    ///      - March 1 00:00 UTC → March 1 17:59 UTC
    function isGlobalLeapDay() public view returns (bool) {
        (uint year, uint month, uint day) = BokkyPooBahsDateTimeLibrary.timestampToDate(block.timestamp);
        uint256 hour = BokkyPooBahsDateTimeLibrary.getHour(block.timestamp);

        if (!BokkyPooBahsDateTimeLibrary.isLeapYear(uint16(year))) return false;
        return (month == 2 && day == 29) || 
               (month == 2 && day == 28 && hour >= 18) || 
               (month == 3 && day == 1 && hour < 18);
    }

    // ===================== Core Minting Logic =====================
    /// @dev Resets counters only on Wednesdays
    function resetHumpdayLimit() internal {
        uint256 currentBlockDay = block.timestamp / 1 days;
        if (currentBlockDay != humpdayState.resetBlock && isGlobalHumpday()) {
            humpdayState = HumpdayState({
                minted: 0,
                lastTimestamp: block.timestamp,
                resetBlock: currentBlockDay
            });
            emit HumpdayReset(currentBlockDay);
            emit HumpdayStateUpdate(0, block.timestamp, currentBlockDay);
        }
    }

    /// @notice Allows owner to manually trigger reset (testing only)
    function testResetHumpdayLimit() public onlyOwner {
        resetHumpdayLimit();
    }

    function humpdayMint(address to) public nonReentrant whenNotPaused {
        if (tx.origin != msg.sender) revert OnlyEOA();
        if (!isGlobalHumpday()) revert HumpdayOnly();
        resetHumpdayLimit();

        if (isGlobalLeapDay()) {
            // Leap Day: 5 tokens max per user, NO TOTAL CAP
            if (userMinted[msg.sender] + LEAP_MINT_LIMIT > LEAP_MINT_LIMIT) {
                revert LeapLimitExceeded();
            }
            userMinted[msg.sender] += LEAP_MINT_LIMIT;
            _mint(to, LEAP_MINT_LIMIT);
            emit TokensMinted(msg.sender, LEAP_MINT_LIMIT, true);
        } else {
            // Normal Wednesday: 1 token per user, 555.555 total cap
            if (userMinted[msg.sender] > 0) revert AlreadyMinted();
            if (humpdayState.minted + REGULAR_MINT_LIMIT > HUMP_DAY_LIMIT) {
                revert WeeklyLimitExceeded();
            }
            userMinted[msg.sender] = REGULAR_MINT_LIMIT;
            humpdayState.minted += REGULAR_MINT_LIMIT;
            _mint(to, REGULAR_MINT_LIMIT);
            emit TokensMinted(msg.sender, REGULAR_MINT_LIMIT, false);
        }
    }

    // ===================== Utility =====================
    function version() public pure returns (string memory) {
        return "1.2.0"; // Updated version for these changes
    }
}