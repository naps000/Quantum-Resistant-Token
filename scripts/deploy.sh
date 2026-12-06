#!/usr/bin/env bash
# Deploy the built Vector program.
#
#   scripts/deploy.sh <devnet|mainnet-beta|URL> keys/program-keypair.json
#
# The fee wallet (solana config's keypair, or $FEE_WALLET) pays for the deploy
# and becomes the upgrade authority. After testing, make the program
# immutable so no one can swap its code and drain the vaults:
#
#   solana program set-upgrade-authority <PROGRAM_ID> --final --url <cluster>
set -euo pipefail

CLUSTER="${1:?usage: scripts/deploy.sh <devnet|mainnet-beta|URL> <program-keypair.json>}"
KEYPAIR="${2:?usage: scripts/deploy.sh <devnet|mainnet-beta|URL> <program-keypair.json>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SO="$ROOT/vendor/vector/target/deploy/vector.so"
SDK="$ROOT/vendor/vector/sdk/ts/src/scheme.ts"

[[ -f "$SO" ]] || { echo "Build first: scripts/build-program.sh" >&2; exit 1; }
PROGRAM_ID="$(solana-keygen pubkey "$KEYPAIR")"
grep -q "$PROGRAM_ID" "$SDK" || {
  echo "The build does not use $PROGRAM_ID. Run scripts/set-program-id.sh $KEYPAIR, then rebuild." >&2
  exit 1
}

FEE_ARGS=()
[[ -n "${FEE_WALLET:-}" ]] && FEE_ARGS=(--keypair "$FEE_WALLET")

solana program deploy "$SO" --program-id "$KEYPAIR" --url "$CLUSTER" "${FEE_ARGS[@]}"
echo
echo "Deployed $PROGRAM_ID to $CLUSTER."
echo "When testing is done, make it immutable:"
echo "  solana program set-upgrade-authority $PROGRAM_ID --final --url $CLUSTER"
