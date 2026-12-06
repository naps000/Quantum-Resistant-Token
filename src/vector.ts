/**
 * The parts of Blueshift's Vector TypeScript SDK this project uses, imported
 * from the pinned submodule in `vendor/vector`. Importing the Falcon-512
 * scheme file directly keeps the other schemes' crypto out of the CLI.
 *
 * The program ID comes from `vendor/vector/sdk/ts/src/scheme.ts`. Run
 * `scripts/set-program-id.sh` to point it (and the on-chain program) at your
 * own deployment.
 */
export {
  FALCON512,
  FALCON_SECRET_KEY_LEN,
  falcon512Keygen,
  falcon512PublicKey,
  createInitializeFalcon512,
  signAdvanceInstructionFalcon512,
  signDigestFalcon512,
  type Falcon512Keypair,
} from "../vendor/vector/sdk/ts/src/schemes/falcon512.js";
export {
  PROGRAM_ID,
  findVectorPda,
  deserializeVectorAccount,
  type VectorAccount,
} from "../vendor/vector/sdk/ts/src/scheme.js";
export { createAdvanceInstruction, createPassthroughInstruction, createWithdrawSubinstruction } from "../vendor/vector/sdk/ts/src/instructions.js";
export { advanceVectorDigest } from "../vendor/vector/sdk/ts/src/digest.js";
export { createV1Transaction } from "../vendor/vector/sdk/ts/src/transaction.js";
