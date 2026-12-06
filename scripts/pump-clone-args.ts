/**
 * Print `solana-test-validator` flags that clone everything the simulation
 * touches on Pump.fun from devnet, so the same flow can run on a local
 * validator with free SOL:
 *
 *   solana-test-validator --url devnet $(npx tsx scripts/pump-clone-args.ts) ...
 */
import { PUMP_FEES_PROGRAM_ID, PUMP_PROGRAM_ID, MAYHEM_PROGRAM_ID, BUYBACK_FEE_RECIPIENTS, pumpPdas } from "../src/pump.js";

const programs = [PUMP_PROGRAM_ID, PUMP_FEES_PROGRAM_ID, MAYHEM_PROGRAM_ID];
const accounts = [
  await pumpPdas.global(),
  await pumpPdas.feeConfig(),
  await pumpPdas.globalParams(),
  await pumpPdas.solVault(),
  BUYBACK_FEE_RECIPIENTS[0],
];

const args = [
  ...programs.flatMap((p) => ["--clone-upgradeable-program", p.toBase58()]),
  ...accounts.flatMap((a) => ["--maybe-clone", a.toBase58()]),
];
console.log(args.join(" "));
