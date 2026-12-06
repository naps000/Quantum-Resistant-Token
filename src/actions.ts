/**
 * On-chain actions shared by the CLI and the devnet simulation. Each sends
 * one V1 transaction paid by `feeWallet` (an ordinary Ed25519 wallet) and
 * returns its signature.
 */
import { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";

import { createV1Transaction, type Falcon512Keypair } from "./vector.js";
import { TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotent, findAssociatedTokenAddress, type MintInfo } from "./token.js";
import {
  buildBuyExactQuoteInV3,
  buildCollectCreatorFeeV2,
  buildCreateV2,
  buildSweepCreatorFee,
  type CoinMetadata,
} from "./pump.js";
import { buildClaim, buildDeposit, buildInitialize, buildWithdrawSol, fetchVault, vaultAddress } from "./vault.js";

export async function sendTx(
  connection: Connection,
  feeWallet: Keypair,
  instructions: TransactionInstruction[],
  extraSigners: Keypair[] = []
): Promise<string> {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: feeWallet.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([feeWallet, ...extraSigners]);
  const sig = await connection.sendTransaction(tx);
  const { value } = await connection.confirmTransaction(sig, "confirmed");
  if (value.err) throw new Error(`Transaction ${sig} failed: ${JSON.stringify(value.err)}`);
  return sig;
}

async function nonceOf(connection: Connection, publicKey: Uint8Array): Promise<Uint8Array> {
  const account = await fetchVault(connection, publicKey);
  if (!account) throw new Error("Vault not initialized; run qrt init first");
  return account.nonce;
}

async function expiry(connection: Connection, validSlots: number): Promise<bigint> {
  return BigInt(await connection.getSlot()) + BigInt(validSlots);
}

export function initVault(connection: Connection, feeWallet: Keypair, publicKey: Uint8Array) {
  return sendTx(connection, feeWallet, buildInitialize(feeWallet.publicKey, publicKey));
}

/**
 * Launch on Pump.fun with the vault as creator. The fee wallet signs and pays
 * as `user`; a fresh mint keypair signs once to create the mint. No dev buy.
 */
export async function launchCoin(
  connection: Connection,
  feeWallet: Keypair,
  publicKey: Uint8Array,
  metadata: CoinMetadata
): Promise<{ mint: PublicKey; signature: string }> {
  const mint = await Keypair.generate();
  const ix = await buildCreateV2({ mint: mint.publicKey, user: feeWallet.publicKey, creator: vaultAddress(publicKey), metadata });
  const signature = await sendTx(connection, feeWallet, [ix], [mint]);
  return { mint: mint.publicKey, signature };
}

/** A plain buy from `buyer` (its own fee payer). Used by the simulation to create creator fees. */
export async function buy(connection: Connection, buyer: Keypair, mint: PublicKey, lamports: bigint): Promise<string> {
  const ata = await findAssociatedTokenAddress(buyer.publicKey, mint, TOKEN_2022_PROGRAM_ID);
  return sendTx(connection, buyer, [
    createAssociatedTokenAccountIdempotent(buyer.publicKey, ata, buyer.publicKey, mint, TOKEN_2022_PROGRAM_ID),
    await buildBuyExactQuoteInV3({ mint, user: buyer.publicKey, lamports, minTokensOut: 1n }),
  ]);
}

/**
 * Sweep the creator fee off the curve and collect it into the vault.
 * Permissionless: the destination is always the coin's creator, the vault.
 */
export async function collectCreatorFees(connection: Connection, feeWallet: Keypair, mint: PublicKey, publicKey: Uint8Array) {
  const creator = vaultAddress(publicKey);
  return sendTx(connection, feeWallet, [
    await buildSweepCreatorFee({ mint, payer: feeWallet.publicKey, creator }),
    await buildCollectCreatorFeeV2({ creator }),
  ]);
}

/** Withdraw SOL from the vault, authorized by the Falcon key. */
export async function withdrawSol(
  connection: Connection,
  feeWallet: Keypair,
  keypair: Falcon512Keypair,
  to: PublicKey,
  lamports: bigint,
  validSlots = 300
) {
  const { instructions } = buildWithdrawSol({
    keypair,
    nonce: await nonceOf(connection, keypair.publicKey),
    feePayer: feeWallet.publicKey,
    to,
    lamports,
    validUntil: await expiry(connection, validSlots),
  });
  return sendTx(connection, feeWallet, instructions);
}

export async function depositTokens(connection: Connection, feeWallet: Keypair, publicKey: Uint8Array, mint: MintInfo, amount: bigint) {
  const ixs = await buildDeposit({ feePayer: feeWallet.publicKey, depositor: feeWallet.publicKey, publicKey, mint, amount });
  return sendTx(connection, feeWallet, ixs);
}

export async function claimTokens(
  connection: Connection,
  feeWallet: Keypair,
  keypair: Falcon512Keypair,
  mint: MintInfo,
  recipient: PublicKey,
  amount: bigint,
  validSlots = 300
) {
  const { instructions } = await buildClaim({
    keypair,
    nonce: await nonceOf(connection, keypair.publicKey),
    feePayer: feeWallet.publicKey,
    mint,
    recipient,
    amount,
    validUntil: await expiry(connection, validSlots),
  });
  return sendTx(connection, feeWallet, instructions);
}
