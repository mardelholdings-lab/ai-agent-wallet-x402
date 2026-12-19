// Demo AI agent — pay-per-call purchasing under hard guardrails.
//
// Simulates an agent that needs data from paid APIs and must decide, per
// call, whether to PAY or SKIP. It enforces the exact same rules the
// AgentWallet contract enforces on-chain:
//   * per-transaction cap
//   * daily spending limit
//   * payee allowlist
//   * a value rule: never pay more for a call than the data is worth
//
// No chain connection needed. Run:  node agent/agent.js

const GUARDRAILS = {
  perTxCap: 0.05,     // ETH — no single call may cost more than this
  dailyLimit: 0.20,   // ETH — total spend ceiling for the day
  allowlist: ["weather-api", "market-data-api", "news-api"],
};

// A simulated day of API needs: price = what the provider charges per call,
// value = what the data is worth to the agent's task.
const CALLS = [
  { provider: "weather-api",     endpoint: "/forecast",   price: 0.010, value: 0.040 },
  { provider: "market-data-api", endpoint: "/price/BTC",  price: 0.030, value: 0.090 },
  { provider: "random-junk-api", endpoint: "/whatever",   price: 0.005, value: 0.050 }, // not allowlisted
  { provider: "news-api",        endpoint: "/headlines",  price: 0.060, value: 0.200 }, // over per-tx cap
  { provider: "market-data-api", endpoint: "/price/ETH",  price: 0.030, value: 0.080 },
  { provider: "weather-api",     endpoint: "/alerts",     price: 0.010, value: 0.005 }, // not worth the price
  { provider: "news-api",        endpoint: "/summary",    price: 0.045, value: 0.120 },
  { provider: "market-data-api", endpoint: "/orderbook",  price: 0.040, value: 0.100 },
  { provider: "weather-api",     endpoint: "/radar",      price: 0.010, value: 0.030 },
  { provider: "news-api",        endpoint: "/deep-dive",  price: 0.045, value: 0.150 }, // would break daily limit
];

let spentToday = 0;
let paid = 0, skipped = 0;

function decide(call) {
  if (!GUARDRAILS.allowlist.includes(call.provider))
    return { action: "SKIP", reason: "provider not on allowlist" };
  if (call.price > GUARDRAILS.perTxCap)
    return { action: "SKIP", reason: `price ${call.price} over per-tx cap ${GUARDRAILS.perTxCap}` };
  if (call.price > call.value)
    return { action: "SKIP", reason: "price exceeds value of the data" };
  if (spentToday + call.price > GUARDRAILS.dailyLimit)
    return { action: "SKIP", reason: `would exceed daily limit ${GUARDRAILS.dailyLimit} (spent ${spentToday.toFixed(3)})` };
  return { action: "PAY", reason: "within guardrails, price < value" };
}

console.log("AI agent starting — guardrails:", JSON.stringify(GUARDRAILS), "\n");
for (const call of CALLS) {
  const d = decide(call);
  if (d.action === "PAY") { spentToday += call.price; paid++; }
  else skipped++;
  console.log(
    `${d.action.padEnd(4)} ${call.provider}${call.endpoint}` +
    `  price=${call.price.toFixed(3)} ETH  value=${call.value.toFixed(3)} ETH  — ${d.reason}`
  );
}
console.log(`\nDone: ${paid} paid, ${skipped} skipped. Total spent ${spentToday.toFixed(3)} ETH of ${GUARDRAILS.dailyLimit} daily limit.`);
