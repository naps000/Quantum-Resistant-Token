/**
 * The Falcon vault: a Vector Falcon-512 account (a PDA) that owns token
 * accounts. A normal wallet pays fees; only the Falcon key can move tokens out.
 */
import { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";

import {
  FALCON512,
  PROGRAM_ID,
  findVectorPda,
  deserializeVectorAccount,
  createInitializeFalcon512,
  createPassthroughInstruction,
  createWithdrawSubinstruction,
  signAdvanceInstructionFalcon512,
  advanceVectorDigest,
  type Falcon512Keypair,
  type VectorAccount,
} from "./vector.js";
import {
  type MintInfo,
  createAssociatedTokenAccountIdempotent,
  createTransferCheckedInstruction,
  findAssociatedTokenAddress,
} from "./token.js";

/** The vault address for a Falcon-512 public key: `["vector", 4, sha256(pubkey)]` under the Vector program. */
export function vaultAddress(publicKey: Uint8Array): PublicKey {
  return findVectorPda(FALCON512, publicKey)[0];
}

/** The vault's token account for a mint. */
export function vaultTokenAccount(publicKey: Uint8Array, mint: MintInfo): Promise<PublicKey> {
  return findAssociatedTokenAddress(vaultAddress(publicKey), mint.mint, mint.tokenProgram);
}

/** Read the vault account, or null if it has not been initialized. */
export async function fetchVault(connection: Connection, publicKey: Uint8Array): Promise<VectorAccount | null> {
  const info = await connection.getAccountInfo(vaultAddress(publicKey));
  if (!info) return null;
  if (!info.owner.equals(PROGRAM_ID)) {
    throw new Error(`Vault ${vaultAddress(publicKey).toBase58()} is not owned by the Vector program`);
  }
  return deserializeVectorAccount(info.data);
}

/** Fail early, with a clear message, if the Vector program is not deployed on this cluster. */
export async function assertProgramDeployed(connection: Connection): Promise<void> {
  const info = await connection.getAccountInfo(PROGRAM_ID);
  if (!info || !info.executable) {
    throw new Error(
      `The Vector program ${PROGRAM_ID.toBase58()} is not deployed on this cluster. ` +
        "Deploy it first (README: Deploy the program), or point --rpc at the right cluster."
    );
  }
}

/** Register a Falcon-512 public key as a vault. The fee payer funds the account's rent. */
export function buildInitialize(feePayer: PublicKey, publicKey: Uint8Array): TransactionInstruction[] {
  return [createInitializeFalcon512(feePayer, publicKey)];
}

/**
 * Deposit: create the vault's token account if needed, then move tokens into
 * it from `depositor`'s own token account. Anyone can deposit; no Falcon
 * signature is needed.
 */
export async function buildDeposit(params: {
  feePayer: PublicKey;
  depositor: PublicKey;
  publicKey: Uint8Array;
  mint: MintInfo;
  amount: bigint;
}): Promise<TransactionInstruction[]> {
  const { feePayer, depositor, publicKey, mint, amount } = params;
  const vault = vaultAddress(publicKey);
  const vaultAta = await findAssociatedTokenAddress(vault, mint.mint, mint.tokenProgram);
  const source = await findAssociatedTokenAddress(depositor, mint.mint, mint.tokenProgram);
  return [
    createAssociatedTokenAccountIdempotent(feePayer, vaultAta, vault, mint.mint, mint.tokenProgram),
    createTransferCheckedInstruction(source, mint.mint, vaultAta, depositor, amount, mint.decimals, mint.tokenProgram),
  ];
}

export type Claim = {
  /** Every instruction, in order: [create recipient account, advance, passthrough]. */
  instructions: TransactionInstruction[];
  /** The vault's nonce after this claim lands (the signed digest). */
  nextNonce: Uint8Array;
};

/**
 * Claim: move `amount` from the vault to `recipient`, authorized by a
 * Falcon-512 signature over the whole transaction.
 *
 * The signature covers every instruction, the fee payer and `validUntil`, so
 * the fee payer cannot change the recipient, the amount or the expiry.
 * `nonce` is the vault's current nonce (the first 32 bytes of its account).
 */
export async function buildClaim(params: {
  keypair: Falcon512Keypair;
  nonce: Uint8Array;
  feePayer: PublicKey;
  mint: MintInfo;
  recipient: PublicKey;
  amount: bigint;
  validUntil: bigint;
}): Promise<Claim> {
  const { keypair, nonce, feePayer, mint, recipient, amount, validUntil } = params;
  const vault = vaultAddress(keypair.publicKey);
  const vaultAta = await findAssociatedTokenAddress(vault, mint.mint, mint.tokenProgram);
  const recipientAta = await findAssociatedTokenAddress(recipient, mint.mint, mint.tokenProgram);

  const pre = [
    createAssociatedTokenAccountIdempotent(feePayer, recipientAta, recipient, mint.mint, mint.tokenProgram),
  ];
  const transfer = createTransferCheckedInstruction(
    vaultAta,
    mint.mint,
    recipientAta,
    vault,
    amount,
    mint.decimals,
    mint.tokenProgram
  );
  const passthrough = createPassthroughInstruction(FALCON512, keypair.publicKey, [transfer]);
  const advance = signAdvanceInstructionFalcon512(keypair, nonce, pre, [passthrough], feePayer, validUntil);
  const nextNonce = advanceVectorDigest(FALCON512, nonce, keypair.publicKey, pre, [passthrough], feePayer, validUntil);

  return { instructions: [...pre, advance, passthrough], nextNonce };
}

/**
 * Withdraw SOL (for example collected creator fees) from the vault to `to`,
 * authorized by a Falcon-512 signature. Vector refuses to take the vault
 * below its rent-exempt minimum.
 */
export function buildWithdrawSol(params: {
  keypair: Falcon512Keypair;
  nonce: Uint8Array;
  feePayer: PublicKey;
  to: PublicKey;
  lamports: bigint;
  validUntil: bigint;
}): Claim {
  const { keypair, nonce, feePayer, to, lamports, validUntil } = params;
  const withdraw = createWithdrawSubinstruction(FALCON512, keypair.publicKey, to, lamports);
  const passthrough = createPassthroughInstruction(FALCON512, keypair.publicKey, [withdraw]);
  const advance = signAdvanceInstructionFalcon512(keypair, nonce, [], [passthrough], feePayer, validUntil);
  const nextNonce = advanceVectorDigest(FALCON512, nonce, keypair.publicKey, [], [passthrough], feePayer, validUntil);
  return { instructions: [advance, passthrough], nextNonce };
}
