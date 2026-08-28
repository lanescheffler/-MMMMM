// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IHumpdayMintable {
    function humpdayMint() external;
}

/// @notice Test-only helper contract used to prove humpdayMint() is callable
///         by a smart-contract wallet (e.g. Safe, ERC-4337 account), not just EOAs.
contract MintCaller {
    function mintOnBehalfOfSelf(address token) external {
        IHumpdayMintable(token).humpdayMint();
    }
}
