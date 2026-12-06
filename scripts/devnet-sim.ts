/**
 * Devnet simulation: the whole launch, end to end, on Solana devnet.
 *
 *   FEE_WALLET=keys/fee-wallet.json RPC_URL=https://api.devnet.solana.com npx tsx scripts/devnet-sim.ts
 *
 * Needs the Vector program deployed on devnet under the ID in
 * vendor/vector/sdk/ts/src/scheme.ts (scripts/set-program-id.sh, deploy.sh),
 * and a fee wallet with about 0.2 SOL. Writes a Markdown report to
 * $GITHUB_STEP_SUMMARY when run in GitHub Actions, and to stdout.
 *
 * In GitHub Actions it runs on pushes to the solana-falcon-vault and devnet-run
 * branches; set the DEVNET_FEE_WALLET secret to run on devnet itself.
 *
 * Steps:
 *  1. Falcon-512 keypair (in memory) and its vault
 *  2. qrt init: register the vault with Vector
 *  3. qrt launch: Pump.fun create_v2 with creator = vault, paid by the fee wallet, no dev buy
 *  4. Check the coin's on-chain creator is the vault
 *  5. A separate trader buys, so the coin earns creator fees
 *  6. qrt collect-fees: sweep + collect into the vault (permissionless)
 *  7. qrt withdraw-sol: Falcon-signed withdrawal from the vault
 *  8. Attack: a different Falcon key tries to withdraw from the vault (must fail)
 *  9. Attack: the fee wallet redirects a valid withdrawal to itself (must fail)
 */
import { appendFileSync, readFileSync } from "node:fs";

import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";

import {
  FALCON512,
  PROGRAM_ID,
  advanceVectorDigest,
  createAdvanceInstruction,
  createPassthroughInstruction,
  createWithdrawSubinstruction,
  falcon512Keygen,
  signDigestFalcon512,
} from "../src/vector.js";
import { fingerprint } from "../src/keys.js";
import { assertProgramDeployed, buildWithdrawSol, fetchVault, vaultAddress } from "../src/vault.js";
import { readBondingCurveCreator } from "../src/pump.js";
import { buy, collectCreatorFees, initVault, launchCoin, sendTx, withdrawSol } from "../src/actions.js";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const FEE_WALLET = process.env.FEE_WALLET ?? "keys/fee-wallet.json";
const cluster = RPC.includes("devnet") ? "devnet" : RPC.includes("localhost") || RPC.includes("127.0.0.1") ? `custom&customUrl=${encodeURIComponent(RPC)}` : "mainnet-beta";
const txLink = (sig: string) => `[${sig.slice(0, 8)}…](https://explorer.solana.com/tx/${sig}?cluster=${cluster})`;
const addrLink = (a: PublicKey) => `[\`${a.toBase58()}\`](https://explorer.solana.com/address/${a.toBase58()}?cluster=${cluster})`;
const sol = (lamports: bigint | number) => (Number(lamports) / 1e9).toFixed(6);

type Row = { step: string; ok: boolean; detail: string };
const rows: Row[] = [];
const notes: string[] = [];

async function step<T>(name: string, fn: () => Promise<{ value: T; detail: string }>): Promise<T | undefined> {
  process.stdout.write(`- ${name} ... `);
  try {
    const { value, detail } = await fn();
    rows.push({ step: name, ok: true, detail });
    console.log(`ok  ${detail}`);
    return value;
  } catch (err) {
    const msg = (err as Error).message.split("\n")[0].slice(0, 300);
    rows.push({ step: name, ok: false, detail: msg });
    console.log(`FAILED  ${msg}`);
    return undefined;
  }
}

/** Expect a transaction to be rejected; succeed only if it is. */
async function mustFail(fn: () => Promise<string>): Promise<{ value: null; detail: string }> {
  try {
    const sig = await fn();
    throw new Error(`SECURITY FAILURE: the transaction landed (${sig})`);
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.startsWith("SECURITY FAILURE")) throw err;
    // Show why the program refused, from the simulation logs when present.
    const logs: string[] = (err as { logs?: string[] }).logs ?? (err as { transactionLogs?: string[] }).transactionLogs ?? [];
    const why = logs.filter((l) => /failed|error|Error/.test(l)).slice(-2).join(" / ") || msg.split("\n")[0];
    return { value: null, detail: `rejected as expected: ${why.slice(0, 220)}` };
  }
}

async function lamportsOf(connection: Connection, key: PublicKey): Promise<bigint> {
  const info = await connection.getAccountInfo(key);
  return info ? BigInt(info.lamports) : 0n;
}

async function main() {
  const connection = new Connection(RPC, "confirmed");
  const feeWallet = await Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(FEE_WALLET, "utf8"))));
  console.log(`RPC ${RPC}\nVector program ${PROGRAM_ID.toBase58()}\nFee wallet ${feeWallet.publicKey.toBase58()} (${sol(await lamportsOf(connection, feeWallet.publicKey))} SOL)`);
  await assertProgramDeployed(connection);

  const falcon = falcon512Keygen();
  const vault = vaultAddress(falcon.publicKey);
  notes.push(`Vector program: ${addrLink(PROGRAM_ID)}`);
  notes.push(`Fee wallet (Ed25519, pays fees, holds no tokens): ${addrLink(feeWallet.publicKey)}`);
  notes.push(`Falcon key fingerprint: \`${fingerprint(falcon.publicKey).slice(0, 16)}\``);
  notes.push(`Creator vault (PDA, no private key): ${addrLink(vault)}`);

  await step("1. Falcon-512 keypair and vault address", async () => ({
    value: null,
    detail: `897-byte public key, vault ${vault.toBase58()}`,
  }));

  const initSig = await step("2. qrt init: register the vault with Vector", async () => {
    const sig = await initVault(connection, feeWallet, falcon.publicKey);
    return { value: sig, detail: txLink(sig) };
  });
  if (!initSig) return;

  const launched = await step("3. qrt launch: Pump.fun create_v2, creator = vault, no dev buy", async () => {
    const res = await launchCoin(connection, feeWallet, falcon.publicKey, {
      name: "QRT Devnet Simulation",
      symbol: "QRTSIM",
      uri: "https://qubitsol.io/metadata.json",
    });
    return { value: res, detail: `mint ${addrLink(res.mint)}, ${txLink(res.signature)}` };
  });
  if (!launched) return;
  const mint = launched.mint;
  notes.push(`Mint: ${addrLink(mint)}`);

  await step("4. On-chain creator of the coin is the vault", async () => {
    const creator = await readBondingCurveCreator(connection, mint);
    if (!creator) throw new Error("bonding curve not found");
    if (!creator.equals(vault)) throw new Error(`creator is ${creator.toBase58()}, expected the vault`);
    return { value: null, detail: `BondingCurve.creator = ${creator.toBase58()}` };
  });

  const trader = await Keypair.generate();
  await step("5. A separate trader buys 0.05 SOL, earning creator fees", async () => {
    await sendTx(connection, feeWallet, [
      SystemProgram.transfer({ fromPubkey: feeWallet.publicKey, toPubkey: trader.publicKey, lamports: 80_000_000n }),
    ]);
    const sig = await buy(connection, trader, mint, 50_000_000n);
    return { value: sig, detail: `trader ${trader.publicKey.toBase58()}, ${txLink(sig)}` };
  });

  const before = await lamportsOf(connection, vault);
  const collected = await step("6. qrt collect-fees: sweep + collect into the vault", async () => {
    const sig = await collectCreatorFees(connection, feeWallet, mint, falcon.publicKey);
    const after = await lamportsOf(connection, vault);
    if (after <= before) throw new Error(`vault balance did not grow (${sol(before)} -> ${sol(after)} SOL)`);
    return { value: after - before, detail: `+${sol(after - before)} SOL into the vault, ${txLink(sig)}` };
  });

  if (collected && collected > 0n) {
    const amount = collected / 2n;
    await step("7. qrt withdraw-sol: Falcon-signed withdrawal", async () => {
      const start = await lamportsOf(connection, vault);
      const sig = await withdrawSol(connection, feeWallet, falcon, feeWallet.publicKey, amount);
      const end = await lamportsOf(connection, vault);
      if (start - end !== amount) throw new Error(`vault changed by ${sol(start - end)} SOL, expected ${sol(amount)}`);
      return { value: sig, detail: `${sol(amount)} SOL out with a Falcon signature, ${txLink(sig)}` };
    });
  } else {
    rows.push({ step: "7. qrt withdraw-sol: Falcon-signed withdrawal", ok: false, detail: "skipped: no creator fees collected" });
  }

  await step("8. Attack: a different Falcon key signs a withdrawal from the vault", async () =>
    mustFail(async () => {
      const attacker = falcon512Keygen();
      const account = await fetchVault(connection, falcon.publicKey);
      if (!account) throw new Error("vault missing");
      const slot = BigInt(await connection.getSlot()) + 300n;
      const withdraw = createWithdrawSubinstruction(FALCON512, falcon.publicKey, feeWallet.publicKey, 1_000n);
      const passthrough = createPassthroughInstruction(FALCON512, falcon.publicKey, [withdraw]);
      const digest = advanceVectorDigest(FALCON512, account.nonce, falcon.publicKey, [], [passthrough], feeWallet.publicKey, slot);
      const forged = createAdvanceInstruction(FALCON512, falcon.publicKey, signDigestFalcon512(attacker, digest), slot);
      return sendTx(connection, feeWallet, [forged, passthrough]);
    })
  );

  await step("9. Attack: the fee wallet redirects a valid withdrawal to an attacker", async () =>
    mustFail(async () => {
      const account = await fetchVault(connection, falcon.publicKey);
      if (!account) throw new Error("vault missing");
      const attacker = (await Keypair.generate()).publicKey;
      const { instructions } = buildWithdrawSol({
        keypair: falcon,
        nonce: account.nonce,
        feePayer: feeWallet.publicKey,
        to: feeWallet.publicKey,
        lamports: 1_000n,
        validUntil: BigInt(await connection.getSlot()) + 300n,
      });
      // Swap the withdrawal's receiver after the Falcon signature was made.
      const [advance, passthrough] = instructions;
      const tampered = new TransactionInstruction({
        programId: passthrough.programId,
        data: passthrough.data,
        keys: passthrough.keys.map((k) => (k.pubkey.equals(feeWallet.publicKey) ? { ...k, pubkey: attacker } : k)),
      });
      return sendTx(connection, feeWallet, [advance, tampered]);
    })
  );
}

function report() {
  const passed = rows.filter((r) => r.ok).length;
  const md = [
    `## Devnet simulation: ${passed}/${rows.length} steps passed`,
    "",
    `Ran on: **${process.env.SIM_MODE ?? RPC}**`,
    "",
    ...notes.map((n) => `- ${n}`),
    "",
    "| Step | Result | Detail |",
    "| --- | --- | --- |",
    ...rows.map((r) => `| ${r.step} | ${r.ok ? "pass" : "FAIL"} | ${r.detail.replace(/\|/g, "\\|")} |`),
    "",
  ].join("\n");
  console.log(`\n${md}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  return passed === rows.length && rows.length >= 9;
}

main()
  .catch((err) => rows.push({ step: "setup", ok: false, detail: (err as Error).message }))
  .finally(() => process.exit(report() ? 0 : 1));
