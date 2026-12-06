// Read-only mainnet check of the deployed Vector program and the creator vault. No keys needed.
import { appendFileSync } from "node:fs";
const RPC = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
const PROGRAM = process.env.PROGRAM_ID ?? "EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m";
const VAULT = process.env.VAULT ?? "ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC";
async function rpc(method, params) {
  for (let i = 0; ; i++) {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = await r.json().catch(() => ({ error: { code: r.status } }));
    if (!j.error) return j.result;
    if (i < 6 && (j.error.code === 429 || r.status === 429)) { await new Promise((ok) => setTimeout(ok, 2000 * (i + 1))); continue; }
    throw new Error(JSON.stringify(j.error));
  }
}
const out = [];
const prog = (await rpc("getAccountInfo", [PROGRAM, { encoding: "jsonParsed" }])).value;
out.push(`Program ${PROGRAM}: ${prog ? `exists, owner ${prog.owner}, executable ${prog.executable}` : "NOT FOUND"}`);
if (prog?.data?.parsed?.info?.programData) {
  const pdAddr = prog.data.parsed.info.programData;
  const pd = (await rpc("getAccountInfo", [pdAddr, { encoding: "jsonParsed", dataSlice: undefined }])).value;
  const info = pd?.data?.parsed?.info ?? {};
  out.push(`ProgramData ${pdAddr}: deployed slot ${info.slot}, upgrade authority ${info.authority ?? "NONE (immutable)"}, lamports ${pd?.lamports}`);
}
const v = (await rpc("getAccountInfo", [VAULT, { encoding: "base64" }])).value;
if (!v) out.push(`Vault ${VAULT}: NOT FOUND`);
else {
  const data = Buffer.from(v.data[0], "base64");
  out.push(`Vault ${VAULT}: owner ${v.owner} (${v.owner === PROGRAM ? "= Vector program" : "NOT the Vector program"}), data ${data.length} bytes, scheme byte ${data[72]} (${data[72] === 4 ? "Falcon-512" : "?"}), lamports ${v.lamports}`);
}
const md = ["## Mainnet check", "", ...out.map((l) => `- ${l}`), ""].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);

// ---- Token checks (mint, authorities, Pump.fun creator, holders) ----
const MINT = process.env.MINT ?? "6Von6Y1qKPPZArAvghADiW95vfZ2SvVZtbp3utWJ1qse";
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const { PublicKey } = await import("@solana/web3.js");
const t = [];
const m = (await rpc("getAccountInfo", [MINT, { encoding: "jsonParsed" }])).value;
if (!m) t.push(`Mint ${MINT}: NOT FOUND`);
else {
  const info = m.data.parsed.info;
  t.push(`Mint ${MINT}: token program ${m.owner}, decimals ${info.decimals}, supply ${info.supply}`);
  t.push(`Mint authority: ${info.mintAuthority ?? "NONE"} · Freeze authority: ${info.freezeAuthority ?? "NONE"}`);
  for (const ext of info.extensions ?? []) {
    if (ext.extension === "tokenMetadata") t.push(`Metadata: name "${ext.state.name}", symbol "${ext.state.symbol}", uri ${ext.state.uri}, update authority ${ext.state.updateAuthority ?? "NONE"}`);
    else if (ext.extension === "metadataPointer") t.push(`Metadata pointer authority: ${ext.state.authority ?? "NONE"}`);
  }
}
const [curve] = PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"), new PublicKey(MINT).toBuffer()], new PublicKey(PUMP));
const c = (await rpc("getAccountInfo", [curve.toBase58(), { encoding: "base64" }])).value;
if (!c) t.push(`Pump.fun bonding curve ${curve.toBase58()}: NOT FOUND`);
else {
  const d = Buffer.from(c.data[0], "base64");
  const creator = new PublicKey(d.subarray(49, 81)).toBase58();
  t.push(`Pump.fun bonding curve ${curve.toBase58()}: owner ${c.owner}, complete ${d[48] === 1}, creator ${creator} (${creator === VAULT ? "= Falcon vault ✅" : "NOT the vault ❌"})`);
}
let largest = [];
try { largest = (await rpc("getTokenLargestAccounts", [MINT])).value.slice(0, 8); } catch (e) { t.push(`Holders: RPC refused (${e.message})`); }
for (const a of largest) {
  const acc = (await rpc("getAccountInfo", [a.address, { encoding: "jsonParsed" }])).value;
  const owner = acc?.data?.parsed?.info?.owner;
  const tag = owner === curve.toBase58() ? " (bonding curve)" : owner === VAULT ? " (vault)" : "";
  t.push(`Holder ${owner}${tag}: ${a.uiAmountString}`);
}
const sigs = await rpc("getSignaturesForAddress", [MINT, { limit: 1000 }]);
const first = sigs[sigs.length - 1];
if (first) {
  const tx = await rpc("getTransaction", [first.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }]);
  const signers = tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey);
  t.push(`Create tx ${first.signature}: signers ${signers.join(", ")}`);
  const pre = tx.meta.preTokenBalances ?? [], post = tx.meta.postTokenBalances ?? [];
  for (const s of signers) {
    const got = post.filter((b) => b.owner === s && b.mint === MINT).map((b) => b.uiTokenAmount.uiAmountString);
    t.push(`Signer ${s} received in create tx: ${got.length ? got.join(", ") : "0 (no dev buy)"}`);
  }
}
const md2 = ["## Token check", "", ...t.map((l) => `- ${l}`), ""].join("\n");
console.log(md2);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md2);
