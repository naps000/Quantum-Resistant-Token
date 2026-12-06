#!/usr/bin/env bash
# Build the vendored Vector program.
#
#   scripts/build-program.sh
#
# Output: vendor/vector/target/deploy/vector.so
# `--arch v0` is required with cargo-build-sbf 4.4+, which otherwise builds
# SBPF v3 and fails to link the dynamic syscalls Vector's dependencies call.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/vendor/vector"
cargo build-sbf --arch v0 --manifest-path programs/vector/Cargo.toml
ls -l target/deploy/vector.so
