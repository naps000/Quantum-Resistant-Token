/**
 * Pump.fun instructions this project uses, encoded by hand from the public
 * IDL (pump-fun/pump-public-docs, idl/pump.json at e244b35) so they work with
 * @solana/web3.js 3 without the Pump SDK.
 *
 * - create_v2:             launch a coin with `creator` = the Falcon vault, `user` = fee wallet
 * - buy_exact_quote_in_v3: a trade (the devnet simulation uses it to generate creator fees)
 * - sweep_creator_fee:     move the creator fee kept on the curve into the creator vault
 * - collect_creator_fee_v2: pay the creator vault out to the creator (the Falcon vault).
 *                           Permissionless: anyone can call it, the destination is fixed.
 *
 * Docs: docs/instructions/COIN_CREATION.md, TRADE_V3.md, SWEEP_FEES.md, COLLECT_CREATOR_FEE.md
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";

import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./token.js";

export const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
export const PUMP_FEES_PROGRAM_ID = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
export const MAYHEM_PROGRAM_ID = new PublicKey("MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e");
export const WSOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");
/** Buyback fee recipients (docs/FEE_RECIPIENTS.md); any one works for a SOL-paired coin. */
export const BUYBACK_FEE_RECIPIENTS = [
  "5YxQFdt3Tr9zJLvkFccqXVUwhdTWJQc1fFg2YPbxvxeD",
  "9M4giFFMxmFGXtc3feFzRai56WbBqehoSeRE5GK7gf7",
  "GXPFM2caqTtQYC2cJ5yJRi9VDkpsYZXzYdwYpGnLmtDL",
  "3BpXnfJaUTiwXnJNe7Ej1rcbzqTTQUvLShZaWazebsVR",
  "5cjcW9wExnJJiqgLjq7DEG75Pm6JBgE1hNv4B2vHXUW6",
  "EHAAiTxcdDwQ3U4bU6YcMsQGaekdzLS3B5SmYo46kJtL",
  "5eHhjP8JaYkz83CWwvGU2uMUXefd3AazWGx4gpcuEEYD",
  "A7hAgCzFw14fejgCp387JUJRMNyz4j89JKnhtKU8piqW",
].map((a) => new PublicKey(a));

// Anchor discriminators from idl/pump.json
const DISC = {
  createV2: [214, 144, 76, 236, 95, 139, 49, 180],
  buyExactQuoteInV3: [225, 247, 80, 30, 213, 179, 132, 136],
  sweepCreatorFee: [32, 246, 191, 52, 8, 201, 73, 186],
  collectCreatorFeeV2: [207, 17, 138, 242, 4, 34, 19, 56],
};

// Pump Fees `fee_config` seed: ["fee_config", <32 bytes = the pump program id>]
const FEE_CONFIG_SEED2 = Uint8Array.from([
  1, 86, 224, 246, 147, 102, 90, 207, 68, 219, 21, 104, 191, 23, 91, 170,
  81, 137, 203, 151, 245, 210, 255, 59, 101, 93, 43, 182, 253, 109, 24, 176,
]);

const te = new TextEncoder();
const pda = async (seeds: Uint8Array[], program: PublicKey) => (await PublicKey.findProgramAddress(seeds, program))[0];
const ata = (owner: PublicKey, tokenProgram: PublicKey, mint: PublicKey) =>
  pda([owner.toBytes(), tokenProgram.toBytes(), mint.toBytes()], ASSOCIATED_TOKEN_PROGRAM_ID);

export const pumpPdas = {
  global: () => pda([te.encode("global")], PUMP_PROGRAM_ID),
  mintAuthority: () => pda([te.encode("mint-authority")], PUMP_PROGRAM_ID),
  eventAuthority: () => pda([te.encode("__event_authority")], PUMP_PROGRAM_ID),
  bondingCurve: (mint: PublicKey) => pda([te.encode("bonding-curve"), mint.toBytes()], PUMP_PROGRAM_ID),
  creatorVault: (creator: PublicKey) => pda([te.encode("creator-vault"), creator.toBytes()], PUMP_PROGRAM_ID),
  userVolumeAccumulator: (user: PublicKey) => pda([te.encode("user_volume_accumulator"), user.toBytes()], PUMP_PROGRAM_ID),
  feeConfig: () => pda([te.encode("fee_config"), FEE_CONFIG_SEED2], PUMP_FEES_PROGRAM_ID),
  globalParams: () => pda([te.encode("global-params")], MAYHEM_PROGRAM_ID),
  solVault: () => pda([te.encode("sol-vault")], MAYHEM_PROGRAM_ID),
  mayhemState: (mint: PublicKey) => pda([te.encode("mayhem-state"), mint.toBytes()], MAYHEM_PROGRAM_ID),
  ata,
};

// ── Borsh helpers ────────────────────────────────────────────────────
function u64(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
}
function str(s: string): Uint8Array {
  const bytes = te.encode(s);
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
  return out;
}
function concat(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrs = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let off = 0;
  for (const a of arrs) { out.set(a, off); off += a.length; }
  return out;
}

const w = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
const r = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
const s = (pubkey: PublicKey, isWritable = true) => ({ pubkey, isSigner: true, isWritable });

export type CoinMetadata = { name: string; symbol: string; uri: string };

/**
 * `create_v2`: a Token-2022, SOL-paired coin. `user` signs and pays; `creator`
 * is only an address (here, the Falcon vault). Not a mayhem, cashback or
 * holder-rewards coin; standard creator fee schedule. No dev buy.
 */
export async function buildCreateV2(params: {
  mint: PublicKey;
  user: PublicKey;
  creator: PublicKey;
  metadata: CoinMetadata;
}): Promise<TransactionInstruction> {
  const { mint, user, creator, metadata } = params;
  const bondingCurve = await pumpPdas.bondingCurve(mint);
  const solVault = await pumpPdas.solVault();
  const data = concat(
    DISC.createV2,
    str(metadata.name),
    str(metadata.symbol),
    str(metadata.uri),
    creator.toBytes(),
    [0],          // is_mayhem_mode: false
    [0],          // is_cashback_enabled: OptionBool(false)
    u64(0n),      // creator_fee_bps: OptionU64(0) = standard schedule
    [0],          // is_holder_reward: OptionBool(false)
  );
  return new TransactionInstruction({
    programId: PUMP_PROGRAM_ID,
    keys: [
      s(mint),
      r(await pumpPdas.mintAuthority()),
      w(bondingCurve),
      w(await ata(bondingCurve, TOKEN_2022_PROGRAM_ID, mint)),
      r(await pumpPdas.global()),
      s(user),
      r(SystemProgram.programId),
      r(TOKEN_2022_PROGRAM_ID),
      r(ASSOCIATED_TOKEN_PROGRAM_ID),
      w(MAYHEM_PROGRAM_ID),
      r(await pumpPdas.globalParams()),
      w(solVault),
      w(await pumpPdas.mayhemState(mint)),
      w(await ata(solVault, TOKEN_2022_PROGRAM_ID, mint)),
      r(await pumpPdas.eventAuthority()),
      r(PUMP_PROGRAM_ID),
    ],
    data,
  });
}

/**
 * `buy_exact_quote_in_v3` on a SOL-paired Token-2022 coin: spend `lamports`
 * (fees included) for at least `minTokensOut`. The buyer's token account must
 * exist; create it first with createAssociatedTokenAccountIdempotent.
 */
export async function buildBuyExactQuoteInV3(params: {
  mint: PublicKey;
  user: PublicKey;
  lamports: bigint;
  minTokensOut: bigint;
  buybackFeeRecipient?: PublicKey;
}): Promise<TransactionInstruction> {
  const { mint, user, lamports, minTokensOut } = params;
  const bondingCurve = await pumpPdas.bondingCurve(mint);
  return new TransactionInstruction({
    programId: PUMP_PROGRAM_ID,
    keys: [
      r(await pumpPdas.global()),
      r(mint),
      r(WSOL_MINT),
      r(TOKEN_2022_PROGRAM_ID),
      r(TOKEN_PROGRAM_ID),
      w(bondingCurve),
      w(await ata(bondingCurve, TOKEN_2022_PROGRAM_ID, mint)),
      w(await ata(bondingCurve, TOKEN_PROGRAM_ID, WSOL_MINT)),
      s(user),
      w(await ata(user, TOKEN_2022_PROGRAM_ID, mint)),
      w(await ata(user, TOKEN_PROGRAM_ID, WSOL_MINT)),
      w(await pumpPdas.userVolumeAccumulator(user)),
      r(await pumpPdas.feeConfig()),
      w(params.buybackFeeRecipient ?? BUYBACK_FEE_RECIPIENTS[0]),
      r(SystemProgram.programId),
      r(await pumpPdas.eventAuthority()),
      r(PUMP_PROGRAM_ID),
    ],
    data: concat(DISC.buyExactQuoteInV3, u64(lamports), u64(minTokensOut)),
  });
}

/** `sweep_creator_fee` (SOL-paired): move the creator fee kept on the curve into the creator vault. */
export async function buildSweepCreatorFee(params: { mint: PublicKey; payer: PublicKey; creator: PublicKey }): Promise<TransactionInstruction> {
  const { mint, payer, creator } = params;
  const bondingCurve = await pumpPdas.bondingCurve(mint);
  const recipient = await pumpPdas.creatorVault(creator);
  return new TransactionInstruction({
    programId: PUMP_PROGRAM_ID,
    keys: [
      s(payer),
      r(await pumpPdas.global()),
      r(mint),
      r(WSOL_MINT),
      r(TOKEN_PROGRAM_ID),
      r(ASSOCIATED_TOKEN_PROGRAM_ID),
      r(SystemProgram.programId),
      w(bondingCurve),
      w(await ata(bondingCurve, TOKEN_PROGRAM_ID, WSOL_MINT)),
      w(recipient),
      w(await ata(recipient, TOKEN_PROGRAM_ID, WSOL_MINT)),
      r(await pumpPdas.eventAuthority()),
      r(PUMP_PROGRAM_ID),
    ],
    data: Uint8Array.from(DISC.sweepCreatorFee),
  });
}

/** `collect_creator_fee_v2` (SOL-paired): pay the creator vault out to `creator`. Permissionless. */
export async function buildCollectCreatorFeeV2(params: { creator: PublicKey }): Promise<TransactionInstruction> {
  const { creator } = params;
  const creatorVault = await pumpPdas.creatorVault(creator);
  return new TransactionInstruction({
    programId: PUMP_PROGRAM_ID,
    keys: [
      w(creator),
      w(await ata(creator, TOKEN_PROGRAM_ID, WSOL_MINT)),
      w(creatorVault),
      w(await ata(creatorVault, TOKEN_PROGRAM_ID, WSOL_MINT)),
      r(WSOL_MINT),
      r(TOKEN_PROGRAM_ID),
      r(ASSOCIATED_TOKEN_PROGRAM_ID),
      r(SystemProgram.programId),
      r(await pumpPdas.eventAuthority()),
      r(PUMP_PROGRAM_ID),
    ],
    data: Uint8Array.from(DISC.collectCreatorFeeV2),
  });
}

/** Read `BondingCurve.creator`: after the 8-byte discriminator and five u64 reserves + `complete` bool. */
export async function readBondingCurveCreator(
  connection: { getAccountInfo(p: PublicKey): Promise<{ data: Uint8Array } | null> },
  mint: PublicKey
): Promise<PublicKey | null> {
  const info = await connection.getAccountInfo(await pumpPdas.bondingCurve(mint));
  if (!info) return null;
  const CREATOR_OFFSET = 8 + 8 * 5 + 1;
  return new PublicKey(info.data.slice(CREATOR_OFFSET, CREATOR_OFFSET + 32));
}
