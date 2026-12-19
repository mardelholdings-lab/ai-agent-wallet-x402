// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title PayPerCallEscrow
/// @notice A local model of x402-style pay-per-call billing:
///           1. A client deposits ETH up front.
///           2. An authorized reporter confirms verified service calls.
///           3. Each call releases a fixed micro-payment to the provider.
///           4. After expiry, the client withdraws whatever is unspent.
///         The provider cannot over-claim: releases are bounded by the
///         deposited balance and driven only by the reporter's call count,
///         never by the provider.
/// @dev This models the payment flow only. It is NOT the full HTTP 402 /
///      x402 protocol (no HTTP layer, no signed payment headers) — see
///      README. Self-contained, reentrancy-locked payouts.
contract PayPerCallEscrow {
    address public immutable client;
    address public immutable provider;
    address public immutable reporter; // authorized call reporter (e.g. the API gateway)
    uint256 public immutable pricePerCall;
    uint256 public immutable expiry;

    uint256 public totalDeposited;
    uint256 public totalReleased;
    uint256 public callsServed;
    bool public closed; // client has withdrawn the remainder

    bool private _locked;
    modifier nonReentrant() {
        require(!_locked, "Reentrant call");
        _locked = true;
        _;
        _locked = false;
    }

    event Deposited(address indexed client, uint256 amount);
    event CallsReleased(uint256 count, uint256 amount, uint256 totalCalls);
    event Refunded(address indexed client, uint256 amount);

    constructor(address _provider, address _reporter, uint256 _pricePerCall, uint256 _durationSeconds) {
        require(_provider != address(0), "Provider is zero address");
        require(_reporter != address(0), "Reporter is zero address");
        require(_provider != msg.sender, "Provider cannot be client");
        require(_reporter != msg.sender && _reporter != _provider, "Reporter must be a third party");
        require(_pricePerCall > 0, "Price per call must be > 0");
        require(_durationSeconds > 0, "Duration must be > 0");
        client = msg.sender;
        provider = _provider;
        reporter = _reporter;
        pricePerCall = _pricePerCall;
        expiry = block.timestamp + _durationSeconds;
    }

    /// @notice Client funds the escrow. Accepted until expiry.
    function deposit() external payable {
        require(msg.sender == client, "Only client can deposit");
        require(block.timestamp < expiry, "Escrow expired");
        require(!closed, "Escrow closed");
        require(msg.value > 0, "Deposit must be > 0");
        totalDeposited += msg.value;
        emit Deposited(client, msg.value);
    }

    /// @notice Reporter confirms `count` verified calls; the matching
    ///         micro-payments release to the provider immediately.
    ///         Reverts if the claim exceeds the remaining balance —
    ///         over-claiming is impossible.
    function reportCalls(uint256 count) external nonReentrant {
        require(msg.sender == reporter, "Only reporter");
        require(!closed, "Escrow closed");
        require(count > 0, "Count must be > 0");
        uint256 amount = count * pricePerCall;
        require(amount <= address(this).balance, "Claim exceeds balance");
        callsServed += count;
        totalReleased += amount;
        (bool ok, ) = payable(provider).call{value: amount}("");
        require(ok, "Provider payment failed");
        emit CallsReleased(count, amount, callsServed);
    }

    /// @notice After expiry the client takes back every unspent wei.
    function withdrawUnused() external nonReentrant {
        require(msg.sender == client, "Only client");
        require(block.timestamp >= expiry, "Not yet expired");
        require(!closed, "Already withdrawn");
        closed = true;
        uint256 amount = address(this).balance;
        if (amount > 0) {
            (bool ok, ) = payable(client).call{value: amount}("");
            require(ok, "Refund failed");
        }
        emit Refunded(client, amount);
    }

    /// @notice Calls the remaining balance can still pay for.
    function callsRemaining() external view returns (uint256) {
        return address(this).balance / pricePerCall;
    }
}
