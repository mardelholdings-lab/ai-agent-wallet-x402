// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title AgentWallet
/// @notice A smart wallet owned by a human, operated day-to-day by a
///         designated AI agent address — with hard guardrails the agent
///         cannot touch:
///           * per-transaction cap
///           * daily spending limit (calendar day, block timestamp)
///           * payee allowlist
///           * pause / kill switch (owner only)
///         The agent can ONLY execute payments inside those rails.
///         It cannot change limits, the allowlist, the agent, or the owner,
///         and it cannot sweep funds out. Only the owner can.
/// @dev Self-contained (no external imports). Checks-effects-interactions
///      plus a reentrancy lock on every payout.
contract AgentWallet {
    address public owner;
    address public agent;

    uint256 public perTxCap;    // max amount per single payment
    uint256 public dailyLimit;  // max total paid per calendar day
    bool public paused;         // kill switch: blocks all agent payments

    mapping(address => bool) public allowlisted;

    // Daily spend accounting (day = block.timestamp / 1 days)
    uint256 public currentDay;
    uint256 public spentToday;

    bool private _locked;
    modifier nonReentrant() {
        require(!_locked, "Reentrant call");
        _locked = true;
        _;
        _locked = false;
    }
    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }
    modifier onlyAgent() {
        require(msg.sender == agent, "Only agent");
        _;
    }

    event Funded(address indexed from, uint256 amount);
    event Payment(address indexed payee, address token, uint256 amount); // token = address(0) for ETH
    event Swept(address indexed to, address token, uint256 amount);
    event AllowlistUpdated(address indexed payee, bool allowed);
    event LimitsUpdated(uint256 perTxCap, uint256 dailyLimit);
    event AgentUpdated(address indexed newAgent);
    event PauseUpdated(bool paused);

    constructor(address _agent, uint256 _perTxCap, uint256 _dailyLimit) {
        require(_agent != address(0), "Agent is zero address");
        require(_agent != msg.sender, "Agent cannot be owner");
        require(_perTxCap > 0, "Per-tx cap must be > 0");
        require(_dailyLimit >= _perTxCap, "Daily limit below per-tx cap");
        owner = msg.sender;
        agent = _agent;
        perTxCap = _perTxCap;
        dailyLimit = _dailyLimit;
        currentDay = block.timestamp / 1 days;
    }

    receive() external payable {
        emit Funded(msg.sender, msg.value);
    }

    // ------------------------------------------------------------- agent pays

    /// @notice Agent pays ETH to an allowlisted payee, inside the guardrails.
    function payETH(address payee, uint256 amount) external onlyAgent nonReentrant {
        _guardrails(payee, amount);
        _recordSpend(amount);
        (bool ok, ) = payable(payee).call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit Payment(payee, address(0), amount);
    }

    /// @notice Agent pays an ERC-20 token to an allowlisted payee.
    function payToken(address token, address payee, uint256 amount) external onlyAgent nonReentrant {
        require(token != address(0), "Token is zero address");
        _guardrails(payee, amount);
        _recordSpend(amount);
        require(IERC20(token).transfer(payee, amount), "Token transfer failed");
        emit Payment(payee, token, amount);
    }

    // ------------------------------------------------------------ owner sweep

    /// @notice Owner pulls ETH out. The agent can never call this.
    function sweepETH(address to, uint256 amount) external onlyOwner nonReentrant {
        require(to != address(0), "Recipient is zero address");
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "Sweep failed");
        emit Swept(to, address(0), amount);
    }

    /// @notice Owner pulls an ERC-20 token out. The agent can never call this.
    function sweepToken(address token, address to, uint256 amount) external onlyOwner nonReentrant {
        require(token != address(0), "Token is zero address");
        require(to != address(0), "Recipient is zero address");
        require(IERC20(token).transfer(to, amount), "Token sweep failed");
        emit Swept(to, token, amount);
    }

    // ------------------------------------------------------- owner-only config
    // Every function below is onlyOwner. The agent has NO path to any of
    // them — that is the entire point of the wallet.

    function setAllowlist(address payee, bool allowed) external onlyOwner {
        require(payee != address(0), "Payee is zero address");
        allowlisted[payee] = allowed;
        emit AllowlistUpdated(payee, allowed);
    }

    function setLimits(uint256 _perTxCap, uint256 _dailyLimit) external onlyOwner {
        require(_perTxCap > 0, "Per-tx cap must be > 0");
        require(_dailyLimit >= _perTxCap, "Daily limit below per-tx cap");
        perTxCap = _perTxCap;
        dailyLimit = _dailyLimit;
        emit LimitsUpdated(_perTxCap, _dailyLimit);
    }

    function setAgent(address _agent) external onlyOwner {
        require(_agent != address(0), "Agent is zero address");
        require(_agent != owner, "Agent cannot be owner");
        agent = _agent;
        emit AgentUpdated(_agent);
    }

    /// @notice Kill switch. While paused, every agent payment reverts.
    ///         The owner can still sweep funds out.
    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit PauseUpdated(_paused);
    }

    // ------------------------------------------------------------------ views

    /// @notice Amount the agent could still spend today.
    function remainingToday() external view returns (uint256) {
        if (block.timestamp / 1 days != currentDay) return dailyLimit;
        return dailyLimit - spentToday;
    }

    // --------------------------------------------------------------- internal

    function _guardrails(address payee, uint256 amount) internal view {
        require(!paused, "Wallet is paused");
        require(amount > 0, "Amount must be > 0");
        require(amount <= perTxCap, "Over per-transaction cap");
        require(allowlisted[payee], "Payee not allowlisted");
    }

    function _recordSpend(uint256 amount) internal {
        uint256 today = block.timestamp / 1 days;
        if (today != currentDay) {
            currentDay = today;
            spentToday = 0;
        }
        require(spentToday + amount <= dailyLimit, "Over daily limit");
        spentToday += amount;
    }
}
