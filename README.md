# ai-agent-wallet-x402

**A smart wallet an AI agent can operate — inside hard guardrails it cannot change — plus an x402-style pay-per-call escrow.**

AI agents are starting to hold wallets and buy services on their own. The open question is not *can* an agent pay, it's *what stops it from paying wrong*. This project is a clean, tested answer: the human sets the rails, the agent runs inside them, and the contract — not the agent's good intentions — enforces every limit.

Solidity ^0.8.20, self-contained (no external imports), EVM — deploys unchanged on Ethereum, Avalanche C-Chain, BNB Chain, Base, and any other EVM network.

## Contracts

### 1. AgentWallet.sol
A wallet owned by a human, operated by a designated agent address.

| Guardrail | Enforced how |
|---|---|
| Per-transaction cap | Any payment above `perTxCap` reverts |
| Daily spending limit | Spend is tallied per calendar day (`block.timestamp / 1 days`) and resets the next day |
| Payee allowlist | Payments to non-allowlisted addresses revert |
| Kill switch | Owner can pause; every agent payment reverts while paused (owner sweep still works) |
| Agent has no admin power | Limits, allowlist, agent, and pause are all `onlyOwner` — the agent cannot raise its own limits, add itself as a payee, replace itself, or sweep funds |
| Owner-only sweep | Only the owner can pull ETH or tokens out |

The agent can pay in **ETH and ERC-20 tokens** through the same guardrails. Payouts use checks-effects-interactions plus a reentrancy lock.

### 2. PayPerCallEscrow.sol
A local model of **x402-style pay-per-call billing**:

1. A **client** deposits ETH up front.
2. An authorized **reporter** (e.g. the API gateway) confirms verified service calls.
3. Each call releases a fixed micro-payment to the **provider** — instantly, on-chain.
4. After expiry, the client withdraws whatever is unspent.

The provider cannot over-claim: releases are driven only by the reporter's call count and are bounded by the deposited balance. A claim that exceeds the balance reverts.

### 3. MockERC20.sol
Test-only minimal ERC-20 used to exercise the wallet's token path. Not for production.

## Demo front-end (`frontend/`)

An agent-console UI for both contracts: MetaMask connect with automatic
role detection (owner / agent / observer), live AgentWallet state (owner,
agent, balance, paused, per-tx cap, daily limit, spent today, remaining
today), an allowlist checker, owner controls (allowlist add/remove, set
limits, pause/unpause kill switch, sweep ETH), an agent Pay panel that
succeeds only inside the guardrails, and a PayPerCallEscrow panel (price
per call, calls reported, deposited/released/balance, client deposit,
reporter call release, post-expiry withdrawal). Static HTML + ethers v6 —
open `frontend/index.html`, deploy the contracts on a testnet (Sepolia /
BNB Testnet / Base Sepolia), paste the addresses, and operate. Testnet
demo only; the escrow remains a local model of x402-style flows.

## Demo agent

`agent/agent.js` is a standalone simulation of the agent's decision loop (plain Node, no chain connection). Given simulated API prices, values, and a budget, it decides **PAY / SKIP** per call under the same rules the contract enforces — allowlist, per-tx cap, daily limit — plus a value rule (never pay more than the data is worth):

```
$ node agent/agent.js
PAY  weather-api/forecast     price=0.010 ETH  value=0.040 ETH — within guardrails, price < value
SKIP random-junk-api/whatever price=0.005 ETH  value=0.050 ETH — provider not on allowlist
SKIP news-api/headlines       price=0.060 ETH  value=0.200 ETH — price over per-tx cap
...
Done: 6 paid, 4 skipped. Total spent 0.165 ETH of 0.2 daily limit.
```

## Tests

```
npm install && npm test
```

**38/38 checks pass** (solc 0.8.20, Ganache, ethers v6) — see [TEST-REPORT.md](TEST-REPORT.md). Coverage includes: in-limit payments (ETH + ERC-20), over-cap revert, non-allowlisted payee revert, daily-limit enforcement and next-day reset, every agent admin attempt reverting, kill switch blocking the agent while the owner sweep still works, per-call escrow release with exact amounts, over-claim revert, and client refund of unused funds after expiry.

## Honest scope

- This is a **local model of x402-style payment flows**, not an implementation of the full HTTP 402 / x402 protocol — there is no HTTP layer, no signed payment headers, and no facilitator. The reporter role stands in for off-chain call verification.
- These are **clean template contracts, NOT audited**. Do not hold real client money at scale with them until an independent audit, multisig ownership, and a timelock on admin actions are in place.
- Testnet deployment first; mainnet only after review.

## Author

Built by Mardel Holdings — Solidity / blockchain engineering portfolio.
