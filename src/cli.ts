#!/usr/bin/env -S npx tsx
/**
 * qrt: a Pump.fun launch whose creator is a Falcon-512 vault.
 *
 *   qrt keygen        [--out keys] [--name falcon]
 *   qrt init          --key keys/falcon.pub
 *   qrt launch        --key keys/falcon.pub --coin-name <NAME> --symbol <TICKER> --uri <METADATA_URL> [--yes]
 *   qrt buy           --mint <MINT> --amount <SOL> [--yes]
 *   qrt collect-fees  --key keys/falcon.pub --mint <MINT>
 *   qrt withdraw-sol  --secret keys/falcon.key --to <WALLET> --amount <SOL> [--valid-slots 300] [--yes]
 *   qrt inspect       --key keys/falcon.pub [--mint <MINT>]
 *   qrt deposit       --key keys/falcon.pub --mint <MINT> --amount <AMOUNT>
 *   qrt claim         --secret keys/falcon.key --mint <MINT> --to <WALLET> --amount <AMOUNT> [--valid-slots 300] [--yes]
 *   qrt program-id
 *
 * Common flags: --rpc <URL> (default $RPC_URL or devnet),
 *               --fee-wallet <PATH> (default $FEE_WALLET or ~/.config/solana/id.json).
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import { Connection, Keypair, PublicKey } from "@solana/web3.js";

import { PROGRAM_ID } from "./vector.js";
import { fingerprint, readKeypair, readPublicKey, writeNewKeypair } from "./keys.js";
import { formatAmount, getMintInfo, getTokenBalance, parseAmount } from "./token.js";
import { assertProgramDeployed, fetchVault, vaultAddress, vaultTokenAccount } from "./vault.js";
import { readBondingCurveCreator } from "./pump.js";
import { buy as buyOnCurve, claimTokens, collectCreatorFees, depositTokens, initVault, launchCoin, withdrawSol } from "./actions.js";

const DEFAULT_RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const DEFAULT_FEE_WALLET = process.env.FEE_WALLET ?? join(homedir(), ".config", "solana", "id.json");

const { positionals, values: opts } = parseArgs({
  allowPositionals: true,
  options: {
    rpc: { type: "string", default: DEFAULT_RPC },
    "fee-wallet": { type: "string", default: DEFAULT_FEE_WALLET },
    key: { type: "string" },
    secret: { type: "string" },
    mint: { type: "string" },
    amount: { type: "string" },
    to: { type: "string" },
    out: { type: "string", default: "keys" },
    name: { type: "string", default: "falcon" },
    "coin-name": { type: "string" },
    symbol: { type: "string" },
    uri: { type: "string" },
    "valid-slots": { type: "string", default: "300" },
    yes: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

function need(name: keyof typeof opts): string {
  const v = opts[name];
  if (typeof v !== "string" || v === "") throw new Error(`--${name} is required`);
  return v;
}

async function loadKeypairFile(path: string): Promise<Keypair> {
  let secret: number[];
  try {
    secret = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`Could not read the wallet at ${path} (a Solana CLI keypair JSON file)`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

const connect = () => new Connection(opts.rpc as string, "confirmed");
const validSlots = () => Number(opts["valid-slots"]);

async function confirm(prompt: string, word: string) {
  if (opts.yes) return;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${prompt} Type '${word}' to continue: `);
  rl.close();
  if (answer.trim() !== word) throw new Error("Cancelled");
}

async function keygen() {
  const { secretPath, publicPath, keypair } = writeNewKeypair(opts.out as string, opts.name as string);
  console.log(`Secret key: ${secretPath}  (keep offline, back it up; losing it loses the creator vault forever)`);
  console.log(`Public key: ${publicPath}`);
  console.log(`Fingerprint: ${fingerprint(keypair.publicKey).slice(0, 16)}`);
  console.log(`Vault:       ${vaultAddress(keypair.publicKey).toBase58()}`);
}

async function inspect() {
  const publicKey = readPublicKey(need("key"));
  const vault = vaultAddress(publicKey);
  console.log(`Program:     ${PROGRAM_ID.toBase58()}`);
  console.log(`Fingerprint: ${fingerprint(publicKey).slice(0, 16)}`);
  console.log(`Vault:       ${vault.toBase58()}`);

  const connection = connect();
  const account = await fetchVault(connection, publicKey);
  console.log(`Initialized: ${account ? "yes" : "no (run qrt init)"}`);
  if (account) console.log(`Nonce:       ${Buffer.from(account.nonce).toString("hex")}`);
  const info = await connection.getAccountInfo(vault);
  console.log(`SOL:         ${info ? (Number(info.lamports) / 1e9).toString() : "0"}`);

  if (opts.mint) {
    const mintKey = new PublicKey(opts.mint);
    const creator = await readBondingCurveCreator(connection, mintKey);
    if (creator) console.log(`Coin creator: ${creator.toBase58()} ${creator.equals(vault) ? "(this vault)" : "(NOT this vault)"}`);
    const mint = await getMintInfo(connection, mintKey);
    const ata = await vaultTokenAccount(publicKey, mint);
    const balance = await getTokenBalance(connection, ata);
    console.log(`Tokens:      ${balance === null ? "0" : formatAmount(balance, mint.decimals)}`);
  }
}

async function init() {
  const publicKey = readPublicKey(need("key"));
  const connection = connect();
  await assertProgramDeployed(connection);
  if (await fetchVault(connection, publicKey)) {
    console.log(`Vault ${vaultAddress(publicKey).toBase58()} is already initialized.`);
    return;
  }
  const sig = await initVault(connection, await loadKeypairFile(opts["fee-wallet"] as string), publicKey);
  console.log(`Vault ${vaultAddress(publicKey).toBase58()} initialized: ${sig}`);
}

async function launch() {
  const publicKey = readPublicKey(need("key"));
  const metadata = { name: need("coin-name"), symbol: need("symbol"), uri: need("uri") };
  const connection = connect();
  await assertProgramDeployed(connection);
  if (!(await fetchVault(connection, publicKey))) throw new Error("Vault not initialized; run qrt init first");
  const vault = vaultAddress(publicKey);
  console.log(`Launch ${metadata.name} ($${metadata.symbol}) on Pump.fun with creator ${vault.toBase58()} and no dev buy.`);
  await confirm("This creates the coin for real on this cluster.", "launch");
  const { mint, signature } = await launchCoin(connection, await loadKeypairFile(opts["fee-wallet"] as string), publicKey, metadata);
  console.log(`Mint:    ${mint.toBase58()}`);
  console.log(`Creator: ${vault.toBase58()}`);
  console.log(`Tx:      ${signature}`);
}

async function collectFees() {
  const publicKey = readPublicKey(need("key"));
  const connection = connect();
  const sig = await collectCreatorFees(connection, await loadKeypairFile(opts["fee-wallet"] as string), new PublicKey(need("mint")), publicKey);
  console.log(`Creator fees collected into ${vaultAddress(publicKey).toBase58()}: ${sig}`);
}

async function withdraw() {
  const keypair = readKeypair(need("secret"));
  const lamports = parseAmount(need("amount"), 9);
  const to = new PublicKey(need("to"));
  const connection = connect();
  await assertProgramDeployed(connection);
  console.log(`Withdraw ${formatAmount(lamports, 9)} SOL from ${vaultAddress(keypair.publicKey).toBase58()} to ${to.toBase58()}.`);
  console.log("SOL sent to a normal wallet is no longer protected by the Falcon key.");
  await confirm("", "withdraw");
  const sig = await withdrawSol(connection, await loadKeypairFile(opts["fee-wallet"] as string), keypair, to, lamports, validSlots());
  console.log(`Withdrawn: ${sig}`);
}

async function deposit() {
  const publicKey = readPublicKey(need("key"));
  const connection = connect();
  await assertProgramDeployed(connection);
  const mint = await getMintInfo(connection, new PublicKey(need("mint")));
  const amount = parseAmount(need("amount"), mint.decimals);
  const sig = await depositTokens(connection, await loadKeypairFile(opts["fee-wallet"] as string), publicKey, mint, amount);
  console.log(`Deposited ${formatAmount(amount, mint.decimals)} into ${vaultAddress(publicKey).toBase58()}: ${sig}`);
}

async function claim() {
  const keypair = readKeypair(need("secret"));
  const connection = connect();
  await assertProgramDeployed(connection);
  const mint = await getMintInfo(connection, new PublicKey(need("mint")));
  const amount = parseAmount(need("amount"), mint.decimals);
  const recipient = new PublicKey(need("to"));
  console.log(`Claim ${formatAmount(amount, mint.decimals)} from ${vaultAddress(keypair.publicKey).toBase58()} to ${recipient.toBase58()}`);
  console.log("Tokens sent to a normal wallet are no longer protected by the Falcon key.");
  await confirm("", "claim");
  const sig = await claimTokens(connection, await loadKeypairFile(opts["fee-wallet"] as string), keypair, mint, recipient, amount, validSlots());
  console.log(`Claimed: ${sig}`);
}

async function buy() {
  const connection = connect();
  const mint = new PublicKey(need("mint"));
  const buyer = await loadKeypairFile(opts["fee-wallet"] as string);
  const lamports = parseAmount(need("amount"), 9);
  const balance = await connection.getBalance(buyer.publicKey);
  if (balance - 20_000n < lamports) {
    throw new Error(`Buyer balance ${(Number(balance) / 1e9).toFixed(9)} SOL is too low for a ${formatAmount(lamports, 9)} SOL buy plus tx fees`);
  }
  console.log(`Buy on Pump.fun from ${buyer.publicKey.toBase58()}: ${formatAmount(lamports, 9)} SOL (fees included) of mint ${mint.toBase58()}.`);
  await confirm("This is a real trade on this cluster.", "buy");
  const sig = await buyOnCurve(connection, buyer, mint, lamports);
  console.log(`Bought:   ${sig}`);
}

const commands: Record<string, () => Promise<void>> = {
  keygen,
  inspect,
  init,
  launch,
  buy,
  "collect-fees": collectFees,
  "withdraw-sol": withdraw,
  deposit,
  claim,
  "program-id": async () => console.log(PROGRAM_ID.toBase58()),
};

const command = positionals[0];
if (!command || opts.help || !commands[command]) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\*\*\n?/, "").replace(/^ \* ?/gm, "").trimEnd());
  process.exit(command && !opts.help ? 1 : 0);
}
commands[command]().catch((err: Error) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
