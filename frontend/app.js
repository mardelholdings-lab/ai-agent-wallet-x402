// AgentWallet + PayPerCallEscrow console — ethers v6, MetaMask, testnet only.
// ABIs match contracts/AgentWallet.sol and contracts/PayPerCallEscrow.sol exactly.
const WALLET_ABI = [
  "function owner() view returns (address)",
  "function agent() view returns (address)",
  "function perTxCap() view returns (uint256)",
  "function dailyLimit() view returns (uint256)",
  "function paused() view returns (bool)",
  "function allowlisted(address) view returns (bool)",
  "function spentToday() view returns (uint256)",
  "function remainingToday() view returns (uint256)",
  "function payETH(address payee, uint256 amount)",
  "function sweepETH(address to, uint256 amount)",
  "function setAllowlist(address payee, bool allowed)",
  "function setLimits(uint256 _perTxCap, uint256 _dailyLimit)",
  "function setPaused(bool _paused)"
];
const ESCROW_ABI = [
  "function client() view returns (address)",
  "function provider() view returns (address)",
  "function reporter() view returns (address)",
  "function pricePerCall() view returns (uint256)",
  "function expiry() view returns (uint256)",
  "function totalDeposited() view returns (uint256)",
  "function totalReleased() view returns (uint256)",
  "function callsServed() view returns (uint256)",
  "function closed() view returns (bool)",
  "function callsRemaining() view returns (uint256)",
  "function deposit() payable",
  "function reportCalls(uint256 count)",
  "function withdrawUnused()"
];

let provider, signer, account;
const $ = (id) => document.getElementById(id);
const status = (m) => { $("status").textContent = m; };
const eth = (v) => ethers.formatEther(v) + " ETH";
const short = (a) => a ? a.slice(0, 6) + "…" + a.slice(-4) : "—";
const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();

async function connect() {
  if (!window.ethereum) { status("MetaMask not detected. Install MetaMask to use this demo."); return; }
  provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  signer = await provider.getSigner();
  account = await signer.getAddress();
  $("account").textContent = short(account) + " (" + account + ")";
  status("Wallet connected. Paste the contract addresses and refresh.");
  refreshWallet(); refreshEscrow();
}

function wallet() {
  const addr = $("walletAddr").value.trim();
  if (!ethers.isAddress(addr)) { status("Enter a valid AgentWallet address first."); return null; }
  return new ethers.Contract(addr, WALLET_ABI, signer);
}
function escrow() {
  const addr = $("escrowAddr").value.trim();
  if (!ethers.isAddress(addr)) { status("Enter a valid PayPerCallEscrow address first."); return null; }
  return new ethers.Contract(addr, ESCROW_ABI, signer);
}

async function refreshWallet() {
  const w = wallet(); if (!w || !signer) return;
  try {
    const [owner, agent, cap, daily, paused, spent, remaining, bal] = await Promise.all([
      w.owner(), w.agent(), w.perTxCap(), w.dailyLimit(), w.paused(),
      w.spentToday(), w.remainingToday(), provider.getBalance(await w.getAddress())
    ]);
    $("wOwner").textContent = owner;
    $("wAgent").textContent = agent;
    $("wBalance").textContent = eth(bal);
    $("wPaused").textContent = paused ? "YES — agent payments blocked" : "No";
    $("wCap").textContent = eth(cap);
    $("wDaily").textContent = eth(daily);
    $("wSpent").textContent = eth(spent);
    $("wRemaining").textContent = eth(remaining);
    const roleEl = $("role");
    if (same(account, owner)) {
      roleEl.textContent = "OWNER"; roleEl.className = "badge owner";
      $("ownerPanel").style.display = ""; $("agentPanel").style.display = "none";
    } else if (same(account, agent)) {
      roleEl.textContent = "AGENT"; roleEl.className = "badge agent";
      $("agentPanel").style.display = ""; $("ownerPanel").style.display = "none";
    } else {
      roleEl.textContent = "OBSERVER"; roleEl.className = "badge";
      $("ownerPanel").style.display = "none"; $("agentPanel").style.display = "none";
    }
    status("Wallet refreshed. Role: " + roleEl.textContent + ".");
  } catch (e) { status("Wallet refresh failed: " + (e.shortMessage || e.message)); }
}

async function checkAllowlist() {
  const w = wallet(); if (!w) return;
  const addr = $("checkAddr").value.trim();
  if (!ethers.isAddress(addr)) { status("Enter a valid address to check."); return; }
  try {
    $("checkResult").textContent = (await w.allowlisted(addr)) ? "YES — agent may pay this address" : "NO — agent payments to it revert";
  } catch (e) { status("Check failed: " + (e.shortMessage || e.message)); }
}

async function fund() {
  const w = wallet(); if (!w) return;
  try {
    const amount = ethers.parseEther($("fundAmt").value || "0");
    if (amount <= 0n) { status("Enter an amount to fund."); return; }
    status("Funding wallet… confirm in MetaMask.");
    await (await signer.sendTransaction({ to: await w.getAddress(), value: amount })).wait();
    status("Wallet funded.");
    refreshWallet();
  } catch (e) { status("Fund failed: " + (e.shortMessage || e.message)); }
}

async function alAdd() { return setAl(true); }
async function alRemove() { return setAl(false); }
async function setAl(allowed) {
  const w = wallet(); if (!w) return;
  const addr = $("alAddr").value.trim();
  if (!ethers.isAddress(addr)) { status("Enter a valid payee address."); return; }
  try {
    status((allowed ? "Adding to" : "Removing from") + " allowlist… confirm in MetaMask (owner only).");
    await (await w.setAllowlist(addr, allowed)).wait();
    status("Allowlist updated.");
    refreshWallet();
  } catch (e) { status("Allowlist update failed: " + (e.shortMessage || e.message)); }
}

async function setLimits() {
  const w = wallet(); if (!w) return;
  try {
    const cap = ethers.parseEther($("newCap").value || "0");
    const daily = ethers.parseEther($("newDaily").value || "0");
    status("Setting limits… confirm in MetaMask (owner only). Daily must be ≥ per-tx cap.");
    await (await w.setLimits(cap, daily)).wait();
    status("Limits updated.");
    refreshWallet();
  } catch (e) { status("Set limits failed: " + (e.shortMessage || e.message)); }
}

async function setPaused(p) {
  const w = wallet(); if (!w) return;
  try {
    status((p ? "Pausing" : "Unpausing") + "… confirm in MetaMask (owner only).");
    await (await w.setPaused(p)).wait();
    status(p ? "PAUSED. All agent payments now revert." : "Unpaused. Agent payments live again.");
    refreshWallet();
  } catch (e) { status("Pause change failed: " + (e.shortMessage || e.message)); }
}

async function sweep() {
  const w = wallet(); if (!w) return;
  const to = $("sweepTo").value.trim();
  if (!ethers.isAddress(to)) { status("Enter a valid sweep destination."); return; }
  try {
    const amount = ethers.parseEther($("sweepAmt").value || "0");
    if (amount <= 0n) { status("Enter an amount to sweep."); return; }
    status("Sweeping ETH… confirm in MetaMask (owner only — the agent can never do this).");
    await (await w.sweepETH(to, amount)).wait();
    status("Swept.");
    refreshWallet();
  } catch (e) { status("Sweep failed: " + (e.shortMessage || e.message)); }
}

async function pay() {
  const w = wallet(); if (!w) return;
  const to = $("payTo").value.trim();
  if (!ethers.isAddress(to)) { status("Enter a valid payee address."); return; }
  try {
    const amount = ethers.parseEther($("payAmt").value || "0");
    if (amount <= 0n) { status("Enter an amount to pay."); return; }
    status("Paying… confirm in MetaMask (agent only, inside the guardrails).");
    await (await w.payETH(to, amount)).wait();
    status("Payment sent — it stayed inside every guardrail.");
    refreshWallet();
  } catch (e) { status("Payment reverted (guardrails held): " + (e.shortMessage || e.message)); }
}

async function refreshEscrow() {
  const e = escrow(); if (!e || !signer) return;
  try {
    const [client, prov, reporter, price, expiry, dep, rel, calls, closed, remaining, bal] = await Promise.all([
      e.client(), e.provider(), e.reporter(), e.pricePerCall(), e.expiry(),
      e.totalDeposited(), e.totalReleased(), e.callsServed(), e.closed(),
      e.callsRemaining(), provider.getBalance(await e.getAddress())
    ]);
    $("eClient").textContent = client;
    $("eProvider").textContent = prov;
    $("eReporter").textContent = reporter;
    $("ePrice").textContent = eth(price);
    $("eCalls").textContent = calls.toString();
    $("eDeposited").textContent = eth(dep);
    $("eReleased").textContent = eth(rel);
    $("eBalance").textContent = eth(bal);
    $("eRemaining").textContent = remaining.toString();
    $("eExpiry").textContent = new Date(Number(expiry) * 1000).toLocaleString();
    $("eClosed").textContent = closed ? "Yes" : "No";
    status("Escrow refreshed.");
  } catch (err) { status("Escrow refresh failed: " + (err.shortMessage || err.message)); }
}

async function deposit() {
  const e = escrow(); if (!e) return;
  try {
    const amount = ethers.parseEther($("depAmt").value || "0");
    if (amount <= 0n) { status("Enter a deposit amount."); return; }
    status("Depositing… confirm in MetaMask (client only, before expiry).");
    await (await e.deposit({ value: amount })).wait();
    status("Deposited. The balance now funds per-call releases.");
    refreshEscrow();
  } catch (err) { status("Deposit failed: " + (err.shortMessage || err.message)); }
}

async function report() {
  const e = escrow(); if (!e) return;
  try {
    const count = BigInt($("callCount").value || "0");
    if (count <= 0n) { status("Enter a call count."); return; }
    status("Reporting calls… confirm in MetaMask (reporter only). Payment releases to the provider.");
    await (await e.reportCalls(count)).wait();
    status("Calls released and paid to the provider.");
    refreshEscrow();
  } catch (err) { status("Report failed: " + (err.shortMessage || err.message)); }
}

async function withdrawUnused() {
  const e = escrow(); if (!e) return;
  try {
    status("Withdrawing unused balance… confirm in MetaMask (client only, after expiry).");
    await (await e.withdrawUnused()).wait();
    status("Unused balance returned to the client. Escrow closed.");
    refreshEscrow();
  } catch (err) { status("Withdraw failed: " + (err.shortMessage || err.message)); }
}

$("connect").onclick = connect;
$("wRefresh").onclick = refreshWallet;
$("checkBtn").onclick = checkAllowlist;
$("fund").onclick = fund;
$("alAdd").onclick = alAdd;
$("alRemove").onclick = alRemove;
$("setLimits").onclick = setLimits;
$("pause").onclick = () => setPaused(true);
$("unpause").onclick = () => setPaused(false);
$("sweep").onclick = sweep;
$("pay").onclick = pay;
$("eRefresh").onclick = refreshEscrow;
$("deposit").onclick = deposit;
$("report").onclick = report;
$("withdrawUnused").onclick = withdrawUnused;
