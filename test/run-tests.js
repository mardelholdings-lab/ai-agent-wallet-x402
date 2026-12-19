// ai-agent-wallet-x402 — executable test suite
// Compiles with solc 0.8.20, deploys to a local Ganache chain, and exercises
// the AgentWallet guardrails + the PayPerCallEscrow release/refund paths.
// Run: npm install && npm test
const fs = require("fs");
const path = require("path");
const solc = require("solc");
const ganache = require("ganache");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log("  PASS", name); }
  else { failed++; console.log("  FAIL", name); }
}
async function expectRevert(name, promise) {
  try { await promise; check(name + " (reverts)", false); }
  catch { check(name + " (reverts)", true); }
}

function compile() {
  const files = ["AgentWallet.sol", "PayPerCallEscrow.sol", "MockERC20.sol"];
  const sources = {};
  for (const f of files) sources[f] = { content: fs.readFileSync(path.join(ROOT, "contracts", f), "utf8") };
  const input = { language: "Solidity", sources,
    settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode"] } } } };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors || []).filter(e => e.severity === "error");
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join("\n"));
  const artifacts = {};
  for (const f in out.contracts) for (const c in out.contracts[f])
    if (out.contracts[f][c].evm.bytecode.object) artifacts[c] = out.contracts[f][c];
  return artifacts;
}

async function main() {
  const art = compile();
  console.log("Compiled:", Object.keys(art).join(", "));
  const server = ganache.server({ logging: { quiet: true } });
  await server.listen(0);
  const port = server.address().port;
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${port}`, undefined, { cacheTimeout: -1 });
  const [owner, agent, api, stranger, sink] = await Promise.all(
    [0, 1, 2, 3, 4].map(i => provider.getSigner(i)));
  const ETH = n => ethers.parseEther(String(n));
  const bal = async a => BigInt(await provider.send("eth_getBalance", [await a.getAddress(), "latest"]));
  const advanceTime = async secs => {
    await provider.send("evm_increaseTime", [secs]);
    await provider.send("evm_mine", []);
  };

  async function deploy(name, signer, args = []) {
    const f = new ethers.ContractFactory(art[name].abi, art[name].evm.bytecode.object, signer);
    const c = await f.deploy(...args); await c.waitForDeployment(); return c;
  }

  console.log("\nAgentWallet — guardrails");
  {
    // per-tx cap 0.1 ETH, daily limit 0.25 ETH
    const w = await deploy("AgentWallet", owner, [await agent.getAddress(), ETH(0.1), ETH(0.25)]);
    const apiAddr = await api.getAddress();
    await (await owner.sendTransaction({ to: await w.getAddress(), value: ETH(1) })).wait();

    await expectRevert("pay before allowlist", w.connect(agent).payETH(apiAddr, ETH(0.05)));
    await (await w.connect(owner).setAllowlist(apiAddr, true)).wait();

    const before = await bal(api);
    await (await w.connect(agent).payETH(apiAddr, ETH(0.05))).wait();
    check("agent paid allowlisted payee 0.05 ETH", (await bal(api)) - before === ETH(0.05));
    check("spentToday = 0.05", (await w.spentToday()) === ETH(0.05));

    await expectRevert("over per-tx cap", w.connect(agent).payETH(apiAddr, ETH(0.11)));
    await expectRevert("non-allowlisted payee", w.connect(agent).payETH(await stranger.getAddress(), ETH(0.05)));
    await expectRevert("owner cannot use agent pay path", w.connect(owner).payETH(apiAddr, ETH(0.05)));
    await expectRevert("stranger cannot pay", w.connect(stranger).payETH(apiAddr, ETH(0.05)));

    // daily limit: 0.05 spent, two more 0.1 payments hit exactly 0.25, third reverts
    await (await w.connect(agent).payETH(apiAddr, ETH(0.1))).wait();
    await (await w.connect(agent).payETH(apiAddr, ETH(0.1))).wait();
    check("spentToday = 0.25 (daily limit)", (await w.spentToday()) === ETH(0.25));
    check("remainingToday = 0", (await w.remainingToday()) === 0n);
    await expectRevert("over daily limit", w.connect(agent).payETH(apiAddr, ETH(0.01)));

    // next day resets the allowance
    await advanceTime(86401);
    await (await w.connect(agent).payETH(apiAddr, ETH(0.05))).wait();
    check("daily limit resets next day", (await w.spentToday()) === ETH(0.05));

    console.log("\nAgentWallet — agent has no admin power");
    await expectRevert("agent cannot sweep ETH", w.connect(agent).sweepETH(await agent.getAddress(), ETH(0.1)));
    await expectRevert("agent cannot change limits", w.connect(agent).setLimits(ETH(10), ETH(10)));
    await expectRevert("agent cannot edit allowlist", w.connect(agent).setAllowlist(await agent.getAddress(), true));
    await expectRevert("agent cannot replace itself", w.connect(agent).setAgent(await stranger.getAddress()));
    await expectRevert("agent cannot pause/unpause", w.connect(agent).setPaused(false));

    console.log("\nAgentWallet — kill switch + owner sweep");
    await (await w.connect(owner).setPaused(true)).wait();
    await expectRevert("kill switch blocks agent payment", w.connect(agent).payETH(apiAddr, ETH(0.05)));
    const sinkBefore = await bal(sink);
    await (await w.connect(owner).sweepETH(await sink.getAddress(), ETH(0.2))).wait();
    check("owner sweep works while paused", (await bal(sink)) - sinkBefore === ETH(0.2));
    await (await w.connect(owner).setPaused(false)).wait();
    await (await w.connect(agent).payETH(apiAddr, ETH(0.05))).wait();
    check("agent pays again after unpause", (await w.spentToday()) === ETH(0.1));

    console.log("\nAgentWallet — ERC-20 path");
    const tok = await deploy("MockERC20", owner, [ETH(1000)]);
    const tw = await deploy("AgentWallet", owner, [await agent.getAddress(), ETH(100), ETH(250)]);
    await (await tok.connect(owner).transfer(await tw.getAddress(), ETH(500))).wait();
    await (await tw.connect(owner).setAllowlist(apiAddr, true)).wait();
    await (await tw.connect(agent).payToken(await tok.getAddress(), apiAddr, ETH(40))).wait();
    check("agent paid 40 tokens", (await tok.balanceOf(apiAddr)) === ETH(40));
    await expectRevert("token over per-tx cap", tw.connect(agent).payToken(await tok.getAddress(), apiAddr, ETH(101)));
    await expectRevert("agent cannot sweep tokens", tw.connect(agent).sweepToken(await tok.getAddress(), await agent.getAddress(), ETH(1)));
    await (await tw.connect(owner).sweepToken(await tok.getAddress(), await sink.getAddress(), ETH(60))).wait();
    check("owner token sweep works", (await tok.balanceOf(await sink.getAddress())) === ETH(60));
  }

  console.log("\nPayPerCallEscrow — x402-style pay-per-call");
  {
    // price 0.01 ETH per call, 1-hour window; client=owner, provider=api, reporter=stranger
    const esc = await deploy("PayPerCallEscrow", owner,
      [await api.getAddress(), await stranger.getAddress(), ETH(0.01), 3600]);
    await expectRevert("non-client deposit", esc.connect(api).deposit({ value: ETH(1) }));
    await (await esc.connect(owner).deposit({ value: ETH(1) })).wait();
    check("deposited 1 ETH = 100 calls", (await esc.callsRemaining()) === 100n);

    await expectRevert("provider cannot report calls", esc.connect(api).reportCalls(1));
    await expectRevert("client cannot report calls", esc.connect(owner).reportCalls(1));

    const apiBefore = await bal(api);
    await (await esc.connect(stranger).reportCalls(10)).wait();
    check("10 calls released exactly 0.1 ETH", (await bal(api)) - apiBefore === ETH(0.1));
    check("callsServed = 10", (await esc.callsServed()) === 10n);
    check("totalReleased = 0.1 ETH", (await esc.totalReleased()) === ETH(0.1));

    await expectRevert("over-claim beyond balance", esc.connect(stranger).reportCalls(91));
    await (await esc.connect(stranger).reportCalls(90)).wait();
    check("90 more calls drain escrow exactly", (await provider.getBalance(await esc.getAddress())) === 0n);
    await expectRevert("claim on empty escrow", esc.connect(stranger).reportCalls(1));

    await expectRevert("client refund before expiry", esc.connect(owner).withdrawUnused());
  }
  {
    // refund path: spend a little, expire, client takes the rest back
    const esc = await deploy("PayPerCallEscrow", owner,
      [await api.getAddress(), await stranger.getAddress(), ETH(0.01), 3600]);
    await (await esc.connect(owner).deposit({ value: ETH(1) })).wait();
    await (await esc.connect(stranger).reportCalls(25)).wait(); // 0.25 ETH released
    await expectRevert("non-client refund", esc.connect(api).withdrawUnused());
    await advanceTime(3601);
    const before = await bal(owner);
    await (await esc.connect(owner).withdrawUnused()).wait();
    const gained = (await bal(owner)) - before;
    check("client refunded ~0.75 ETH unused (minus gas)", gained < ETH(0.75) && gained > ETH(0.74));
    await expectRevert("second refund", esc.connect(owner).withdrawUnused());
    await expectRevert("deposit after expiry", esc.connect(owner).deposit({ value: ETH(0.1) }));
  }

  await server.close();
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
