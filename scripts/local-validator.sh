#!/usr/bin/env bash
# Run a local validator with the built Vector program loaded at the ID the SDK
# uses. Needs Agave 4.2.2+ (V1 transactions). Then use --rpc http://localhost:8899.
#
#   scripts/local-validator.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SO="$ROOT/vendor/vector/target/deploy/vector.so"
SDK="$ROOT/vendor/vector/sdk/ts/src/scheme.ts"
[[ -f "$SO" ]] || { echo "Build first: scripts/build-program.sh" >&2; exit 1; }

PROGRAM_ID="$(sed -n 's/^export const PROGRAM_ID = new PublicKey("\([1-9A-HJ-NP-Za-km-z]*\)");$/\1/p' "$SDK")"
exec solana-test-validator --reset --bpf-program "$PROGRAM_ID" "$SO"
