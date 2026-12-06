// Read-only mainnet check of the deployed Vector program and the creator vault. No keys needed.
import { appendFileSync } from "node:fs";
const RPC = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
const PROGRAM = process.env.PROGRAM_ID ?? "EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m";
const VAULT = process.env.VAULT ?? "ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC";
async function rpc(method, params) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result;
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
