/**
 * Offline tests: no validator, no network. They check key handling, address
 * derivation, and that a claim is signed exactly as the on-chain program will
 * verify it (using the Vector SDK's own offline verifier).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";

import { verifyAdvanceTransaction } from "../vendor/vector/sdk/ts/src/verify.js";
import { FALCON512, PROGRAM_ID, findVectorPda, falcon512Keygen, createV1Transaction } from "../src/vector.js";
import { classifyFalconKey, fingerprint, readKeypair, readPublicKey, writeNewKeypair } from "../src/keys.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, formatAmount, parseAmount, type MintInfo } from "../src/token.js";
import { buildClaim, vaultAddress } from "../src/vault.js";

const seed = new Uint8Array(48);
seed[47] = 7;
const KP = falcon512Keygen(seed);

test("keygen writes a 0600 secret and a readable public key", () => {
  const dir = mkdtempSync(join(tmpdir(), "qrt-"));
  const { secretPath, publicPath, keypair } = writeNewKeypair(dir);
  assert.equal(statSync(secretPath).mode & 0o777, 0o600);
  assert.deepEqual(readPublicKey(publicPath), keypair.publicKey);
  assert.deepEqual(readKeypair(secretPath).publicKey, keypair.publicKey);
  assert.throws(() => writeNewKeypair(dir), /already exists/);
});

test("public key is 897 bytes with header 0x09; secret key is recognized", () => {
  assert.equal(KP.publicKey.length, 897);
  assert.equal(KP.publicKey[0], 0x09);
  assert.equal(classifyFalconKey(KP.publicKey), "public");
  assert.equal(classifyFalconKey(KP.secretKey), "secret");
});

test("reading a secret key where a public key belongs is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "qrt-"));
  const p = join(dir, "oops.pub");
  writeFileSync(p, KP.secretKey);
  assert.throws(() => readPublicKey(p), /PRIVATE key/);
});

test("hex-encoded public keys are accepted", () => {
  const dir = mkdtempSync(join(tmpdir(), "qrt-"));
  const p = join(dir, "hex.pub");
  writeFileSync(p, Buffer.from(KP.publicKey).toString("hex") + "\n");
  assert.deepEqual(readPublicKey(p), KP.publicKey);
});

test("vault address matches Vector's PDA: ['vector', 4, sha256(pubkey)]", async () => {
  const [sdkPda] = findVectorPda(FALCON512, KP.publicKey);
  assert.ok(vaultAddress(KP.publicKey).equals(sdkPda));
  const [manual] = await PublicKey.findProgramAddress(
    [new TextEncoder().encode("vector"), Uint8Array.of(4), Buffer.from(fingerprint(KP.publicKey), "hex")],
    PROGRAM_ID
  );
  assert.ok(manual.equals(sdkPda));
});

test("amount parsing and formatting round-trip", () => {
  assert.equal(parseAmount("12.5", 6), 12_500_000n);
  assert.equal(parseAmount("1000000", 6), 1_000_000_000_000n);
  assert.equal(formatAmount(12_500_000n, 6), "12.5");
  assert.throws(() => parseAmount("0.0000001", 6), /decimals/);
});

for (const tokenProgram of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
  test(`claim signature verifies as the program would (${tokenProgram.equals(TOKEN_PROGRAM_ID) ? "Token" : "Token-2022"})`, async () => {
    const feePayer = (await Keypair.generate()).publicKey;
    const recipient = (await Keypair.generate()).publicKey;
    const mint: MintInfo = { mint: (await Keypair.generate()).publicKey, tokenProgram, decimals: 6 };
    const nonce = new Uint8Array(32).fill(9);

    const claim = await buildClaim({
      keypair: KP,
      nonce,
      feePayer,
      mint,
      recipient,
      amount: 5_000_000n,
      validUntil: 1_000n,
    });
    assert.equal(claim.instructions.length, 3);

    const vectors = [{ scheme: FALCON512, identity: KP.publicKey, nonce }];
    const ok = verifyAdvanceTransaction({ transaction: claim.instructions, vectors, feePayer, slot: 999n });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.signers[0].digest, claim.nextNonce);

    // The assembled V1 transaction verifies too (what a relayer checks before paying).
    const tx = createV1Transaction({ feePayer, instructions: claim.instructions, recentBlockhash: PublicKey.default.toBase58() });
    assert.equal(verifyAdvanceTransaction({ transaction: tx, vectors, slot: 999n }).ok, true);

    // A fee payer that changes the recipient breaks the signature.
    const tampered = claim.instructions.map((ix, i) =>
      i === 2 ? new TransactionInstruction({ programId: ix.programId, keys: ix.keys.map((k, j) => (j === ix.keys.length - 2 ? { ...k, pubkey: feePayer } : k)), data: ix.data }) : ix
    );
    assert.equal(verifyAdvanceTransaction({ transaction: tampered, vectors, feePayer }).ok, false);

    // Past its validUntil slot, the claim is refused.
    assert.equal(verifyAdvanceTransaction({ transaction: claim.instructions, vectors, feePayer, slot: 1_001n }).ok, false);

    // A different nonce (an already-used claim) does not verify.
    const used = [{ scheme: FALCON512, identity: KP.publicKey, nonce: claim.nextNonce }];
    assert.equal(verifyAdvanceTransaction({ transaction: claim.instructions, vectors: used, feePayer }).ok, false);
  });
}

test("cli help prints usage", () => {
  const src = readFileSync(new URL("../src/cli.ts", import.meta.url), "utf8");
  assert.match(src, /qrt claim/);
});

test("SOL withdrawal from the vault verifies, and a redirected one does not", async () => {
  const { buildWithdrawSol } = await import("../src/vault.js");
  const feePayer = (await Keypair.generate()).publicKey;
  const attacker = (await Keypair.generate()).publicKey;
  const nonce = new Uint8Array(32).fill(4);
  const w = buildWithdrawSol({ keypair: KP, nonce, feePayer, to: feePayer, lamports: 1_000_000n, validUntil: 500n });
  const vectors = [{ scheme: FALCON512, identity: KP.publicKey, nonce }];
  assert.equal(verifyAdvanceTransaction({ transaction: w.instructions, vectors, feePayer }).ok, true);
  const [advance, passthrough] = w.instructions;
  const redirected = new TransactionInstruction({
    programId: passthrough.programId,
    data: passthrough.data,
    keys: passthrough.keys.map((k) => (k.pubkey.equals(feePayer) ? { ...k, pubkey: attacker } : k)),
  });
  assert.equal(verifyAdvanceTransaction({ transaction: [advance, redirected], vectors, feePayer }).ok, false);
});
