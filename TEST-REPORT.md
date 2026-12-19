# Test Report — ai-agent-wallet-x402

Run: Dec 19, 2026 · solc 0.8.20 · Ganache (local) · ethers v6 · `npm test`

**RESULT: 38 passed, 0 failed**

Compiled clean: AgentWallet, MockERC20, PayPerCallEscrow.

## AgentWallet — guardrails
- PASS pay before allowlist (reverts)
- PASS agent paid allowlisted payee 0.05 ETH
- PASS spentToday = 0.05
- PASS over per-tx cap (reverts)
- PASS non-allowlisted payee (reverts)
- PASS owner cannot use agent pay path (reverts)
- PASS stranger cannot pay (reverts)
- PASS spentToday = 0.25 (daily limit)
- PASS remainingToday = 0
- PASS over daily limit (reverts)
- PASS daily limit resets next day

## AgentWallet — agent has no admin power
- PASS agent cannot sweep ETH (reverts)
- PASS agent cannot change limits (reverts)
- PASS agent cannot edit allowlist (reverts)
- PASS agent cannot replace itself (reverts)
- PASS agent cannot pause/unpause (reverts)

## AgentWallet — kill switch + owner sweep
- PASS kill switch blocks agent payment (reverts)
- PASS owner sweep works while paused
- PASS agent pays again after unpause

## AgentWallet — ERC-20 path
- PASS agent paid 40 tokens
- PASS token over per-tx cap (reverts)
- PASS agent cannot sweep tokens (reverts)
- PASS owner token sweep works

## PayPerCallEscrow — x402-style pay-per-call
- PASS non-client deposit (reverts)
- PASS deposited 1 ETH = 100 calls
- PASS provider cannot report calls (reverts)
- PASS client cannot report calls (reverts)
- PASS 10 calls released exactly 0.1 ETH
- PASS callsServed = 10
- PASS totalReleased = 0.1 ETH
- PASS over-claim beyond balance (reverts)
- PASS 90 more calls drain escrow exactly
- PASS claim on empty escrow (reverts)
- PASS client refund before expiry (reverts)
- PASS non-client refund (reverts)
- PASS client refunded ~0.75 ETH unused (minus gas)
- PASS second refund (reverts)
- PASS deposit after expiry (reverts)

## Demo agent (`node agent/agent.js`)
6 PAY / 4 SKIP across 10 simulated API calls — skips were: non-allowlisted
provider, price over per-tx cap, price above the data's value, and a call
that would have broken the daily limit. Total spent 0.165 ETH of the
0.20 ETH daily limit.

Note: functional + access-control tests on a local chain. This is not a
security audit.
