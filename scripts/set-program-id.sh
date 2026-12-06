#!/usr/bin/env bash
# Point the vendored Vector program and SDK at your own program ID.
#
#   scripts/set-program-id.sh keys/program-keypair.json
#
# Vector's upstream ID (vectorcLB...) is not deployed, and only Blueshift holds
# its keypair, so a deployment of your own needs its own ID. This rewrites the
# ID in two files inside vendor/vector:
#   programs/vector/src/lib.rs   (declare_id!, built into the program)
#   sdk/ts/src/scheme.ts         (PROGRAM_ID, used by the CLI)
# The submodule then shows as modified; that is expected.
set -euo pipefail

KEYPAIR="${1:?usage: scripts/set-program-id.sh <program-keypair.json>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIB="$ROOT/vendor/vector/programs/vector/src/lib.rs"
SDK="$ROOT/vendor/vector/sdk/ts/src/scheme.ts"

NEW_ID="$(solana-keygen pubkey "$KEYPAIR")"
OLD_ID="$(sed -n 's/^export const PROGRAM_ID = new PublicKey("\([1-9A-HJ-NP-Za-km-z]*\)");$/\1/p' "$SDK")"
if [[ -z "$OLD_ID" ]]; then
  echo "Could not find PROGRAM_ID in $SDK" >&2
  exit 1
fi

sed -i.bak "s/$OLD_ID/$NEW_ID/" "$LIB" "$SDK"
rm -f "$LIB.bak" "$SDK.bak"
grep -q "$NEW_ID" "$LIB" && grep -q "$NEW_ID" "$SDK"
echo "Program ID: $OLD_ID -> $NEW_ID"
