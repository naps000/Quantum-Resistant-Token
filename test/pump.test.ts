/**
 * Offline checks of the hand-encoded Pump.fun instructions against the
 * public IDL and docs (pump-fun/pump-public-docs at e244b35).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { Keypair, PublicKey } from "@solana/web3.js";

import {
  MAYHEM_PROGRAM_ID,
  PUMP_PROGRAM_ID,
  buildBuyExactQuoteInV3,
  buildCollectCreatorFeeV2,
  buildCreateV2,
  buildSweepCreatorFee,
  pumpPdas,
} from "../src/pump.js";
import { falcon512Keygen } from "../src/vector.js";
import { vaultAddress } from "../src/vault.js";

const seed = new Uint8Array(48);
seed[47] = 3;
const vault = vaultAddress(falcon512Keygen(seed).publicKey);

test("fee_config PDA matches the address in TRADE_V3.md", async () => {
  assert.equal((await pumpPdas.feeConfig()).toBase58(), "8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt");
});

test("mayhem program id matches the bytes in the IDL", () => {
  const idlBytes = [5, 42, 229, 215, 167, 218, 167, 36, 166, 234, 176, 167, 41, 84, 145, 133, 90, 212, 160, 103, 22, 96, 103, 76, 78, 3, 69, 89, 128, 61, 101, 163];
  assert.ok(new PublicKey(Uint8Array.from(idlBytes)).equals(MAYHEM_PROGRAM_ID));
});

test("create_v2: 16 accounts, creator = vault, user and mint sign", async () => {
  const mint = (await Keypair.generate()).publicKey;
  const user = (await Keypair.generate()).publicKey;
  const ix = await buildCreateV2({ mint, user, creator: vault, metadata: { name: "Test", symbol: "TST", uri: "https://x.y/m.json" } });
  assert.ok(ix.programId.equals(PUMP_PROGRAM_ID));
  assert.equal(ix.keys.length, 16);
  assert.deepEqual([...ix.data.slice(0, 8)], [214, 144, 76, 236, 95, 139, 49, 180]);
  const signers = ix.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58()).sort();
  assert.deepEqual(signers, [mint.toBase58(), user.toBase58()].sort());
  // creator follows the three strings
  const strings = 3 * 4 + "Test".length + "TST".length + "https://x.y/m.json".length;
  assert.ok(new PublicKey(ix.data.slice(8 + strings, 8 + strings + 32)).equals(vault));
  assert.equal(ix.data.length, 8 + strings + 32 + 1 + 1 + 8 + 1);
  assert.ok(!ix.keys.some((k) => k.pubkey.equals(vault)), "the vault never has to sign or appear as an account");
});

test("buy_exact_quote_in_v3: 17 accounts, discriminator, amounts", async () => {
  const mint = (await Keypair.generate()).publicKey;
  const user = (await Keypair.generate()).publicKey;
  const ix = await buildBuyExactQuoteInV3({ mint, user, lamports: 50_000_000n, minTokensOut: 1n });
  assert.equal(ix.keys.length, 17);
  assert.deepEqual([...ix.data.slice(0, 8)], [225, 247, 80, 30, 213, 179, 132, 136]);
  const view = new DataView(ix.data.buffer, ix.data.byteOffset);
  assert.equal(view.getBigUint64(8, true), 50_000_000n);
  assert.equal(view.getBigUint64(16, true), 1n);
});

test("sweep and collect pay the creator vault of the Falcon vault", async () => {
  const mint = (await Keypair.generate()).publicKey;
  const payer = (await Keypair.generate()).publicKey;
  const creatorVault = await pumpPdas.creatorVault(vault);
  const sweep = await buildSweepCreatorFee({ mint, payer, creator: vault });
  assert.equal(sweep.keys.length, 13);
  assert.ok(sweep.keys[9].pubkey.equals(creatorVault));
  const collect = await buildCollectCreatorFeeV2({ creator: vault });
  assert.equal(collect.keys.length, 10);
  assert.ok(collect.keys[0].pubkey.equals(vault));
  assert.ok(collect.keys[2].pubkey.equals(creatorVault));
  assert.ok(!collect.keys.some((k) => k.isSigner), "collect is permissionless");
});
