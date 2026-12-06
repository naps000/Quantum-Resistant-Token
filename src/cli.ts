#!/usr/bin/env -S npx tsx
/**
 * qrt: Falcon-512 vaults for Solana tokens.
 *
 *   qrt keygen   [--out keys] [--name falcon]
 *   qrt inspect  --key keys/falcon.pub [--mint <MINT>]
 *   qrt init     --key keys/falcon.pub
 *   qrt deposit  --key keys/falcon.pub --mint <MINT> --amount <AMOUNT>
 *   qrt claim    --secret keys/falcon.key --mint <MINT> --to <WALLET> --amount <AMOUNT> [--valid-slots 300] [--yes]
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

import { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";

import { PROGRAM_ID, createV1Transaction } from "./vector.js";
import { fingerprint, readKeypair, readPublicKey, writeNewKeypair } from "./keys.js";
import { formatAmount, getMintInfo, getTokenBalance, parseAmount } from "./token.js";
import {
  assertProgramDeployed,
  buildClaim,
  buildDeposit,
  buildInitialize,
  fetchVault,
  vaultAddress,
  vaultTokenAccount,
} from "./vault.js";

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

async function loadFeeWallet(): Promise<Keypair> {
  const path = opts["fee-wallet"] as string;
  let secret: number[];
  try {
    secret = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`Could not read the fee wallet at ${path} (a Solana CLI keypair JSON file)`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

function connect(): Connection {
  return new Connection(opts.rpc as string, "confirmed");
}

async function send(connection: Connection, feeWallet: Keypair, instructions: TransactionInstruction[]): Promise<string> {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: feeWallet.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([feeWallet]);
  const sig = await connection.sendTransaction(tx);
  const { value } = await connection.confirmTransaction(sig, "confirmed");
  if (value.err) throw new Error(`Transaction ${sig} failed: ${JSON.stringify(value.err)}`);
  return sig;
}

async function keygen() {
  const { secretPath, publicPath, keypair } = writeNewKeypair(opts.out as string, opts.name as string);
  console.log(`Secret key: ${secretPath}  (keep offline, back it up; losing it locks the vault forever)`);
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

  if (opts.mint) {
    const mint = await getMintInfo(connection, new PublicKey(opts.mint));
    const ata = await vaultTokenAccount(publicKey, mint);
    const balance = await getTokenBalance(connection, ata);
    console.log(`Token acct:  ${ata.toBase58()}`);
    console.log(`Balance:     ${balance === null ? "0 (no token account yet)" : formatAmount(balance, mint.decimals)}`);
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
  const feeWallet = await loadFeeWallet();
  const sig = await send(connection, feeWallet, buildInitialize(feeWallet.publicKey, publicKey));
  console.log(`Vault ${vaultAddress(publicKey).toBase58()} initialized: ${sig}`);
}

async function deposit() {
  const publicKey = readPublicKey(need("key"));
  const connection = connect();
  await assertProgramDeployed(connection);
  if (!(await fetchVault(connection, publicKey))) throw new Error("Vault not initialized; run qrt init first");
  const mint = await getMintInfo(connection, new PublicKey(need("mint")));
  const amount = parseAmount(need("amount"), mint.decimals);
  const feeWallet = await loadFeeWallet();
  const ixs = await buildDeposit({ feePayer: feeWallet.publicKey, depositor: feeWallet.publicKey, publicKey, mint, amount });
  const sig = await send(connection, feeWallet, ixs);
  console.log(`Deposited ${formatAmount(amount, mint.decimals)} into ${vaultAddress(publicKey).toBase58()}: ${sig}`);
}

async function claim() {
  const keypair = readKeypair(need("secret"));
  const connection = connect();
  await assertProgramDeployed(connection);
  const account = await fetchVault(connection, keypair.publicKey);
  if (!account) throw new Error("Vault not initialized");
  const mint = await getMintInfo(connection, new PublicKey(need("mint")));
  const amount = parseAmount(need("amount"), mint.decimals);
  const recipient = new PublicKey(need("to"));
  const feeWallet = await loadFeeWallet();
  const validUntil = BigInt(await connection.getSlot()) + BigInt(opts["valid-slots"] as string);

  console.log(`Claim ${formatAmount(amount, mint.decimals)} from ${vaultAddress(keypair.publicKey).toBase58()} to ${recipient.toBase58()}`);
  console.log("Tokens sent to a normal wallet are no longer protected by the Falcon key.");
  if (!opts.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Type 'claim' to sign and send: ");
    rl.close();
    if (answer.trim() !== "claim") throw new Error("Cancelled");
  }

  const { instructions } = await buildClaim({
    keypair,
    nonce: account.nonce,
    feePayer: feeWallet.publicKey,
    mint,
    recipient,
    amount,
    validUntil,
  });
  const sig = await send(connection, feeWallet, instructions);
  console.log(`Claimed: ${sig}`);
}

const commands: Record<string, () => Promise<void>> = {
  keygen,
  inspect,
  init,
  deposit,
  claim,
  "program-id": async () => console.log(PROGRAM_ID.toBase58()),
};

const command = positionals[0];
if (!command || opts.help || !commands[command]) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\*\*\n?/, "").replace(/^ \* ?/gm, ""));
  process.exit(command && !opts.help ? 1 : 0);
}
commands[command]().catch((err: Error) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
