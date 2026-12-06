# Launchpad Handoff — Quantum-Resistant Pump.fun Launches

**Audience:** a launchpad / token-launch operations team that wants to run future
pump.fun coin launches whose **creator is a post-quantum (Falcon-512) vault PDA**
instead of an ECDSA wallet. This document is self-contained: everything needed to
build, deploy and operate the toolchain is here. The repo's other runbooks
(`MAINNET-DEPLOY.md`, `DEVNET-LAUNCH.md`, `README.md`) cover the operator's own
deployment history and can be used as reference.

---

## 1. What you get (TL;DR)

You run a CLI (`qrt`) that:

1. Generates a Falcon-512 keypair per coin and derives its **vault PDA** on Solana
   (PDA seeds: `falcon pubkey + program ID`). The vault is initialized and verified
   on-chain by the deployed Vector program.
2. Calls pump.fun's `create_v2` with **`creator = <vault PDA>`** and your ordinary
   wallet merely signing/paying. The coin's creator, fee recipient and (via the
   vault) all privileged control therefore live behind a Falcon-512 post-quantum
   signature — nobody can claim, sign or mint-anything with a wallet key.
3. Lets you later **collect creator fees** (permissionless sweep into the vault)
   and **withdraw them Falcon-signed** to a normal wallet.

Mint authority and freeze authority are set to `None` **in the same create
transaction** — supply is fixed at 1B / 6 dp, standard Token-2022 SOL-paired coin.

Per-coin happy path (after the one-time program setup in §5):

```bash
node_modules/.bin/tsx src/cli.ts keygen  --out keys --name <COIN>          # 1. new Falcon key
tsx src/cli.ts init    --key keys/<COIN>.pub --rpc <RPC>                    # 2. init vault
tsx src/cli.ts launch  --key keys/<COIN>.pub --coin-name "<NAME>" \
  --symbol "<TICKER>" --uri <METADATA_URL> --rpc <RPC> --yes               # 3. launch on pump.fun
tsx src/cli.ts inspect --key keys/<COIN>.pub --mint <MINT> --rpc <RPC>     # 4. verify
```

(`tsx` is a devDependency; run via `npx tsx src/cli.ts …` or `npm run qrt -- …`.)

### Fees (the part that differs from a normal pump.fun launch)

Because the coin's `creator` is a PDA, **the pump.fun website "Collect" button
can never be used for your coins** — it requires connecting the creator wallet.
That is the point, and the QRT CLI is the only claim path:

```bash
tsx src/cli.ts collect-fees --key keys/<COIN>.pub --mint <MINT>                     # sweep + collect INTO the vault (any payer)
tsx src/cli.ts withdraw-sol --secret keys/<COIN>.key --to <NORMAL_WALLET> --amount <SOL> --yes   # Falcon-signed payout
```

- `collect-fees` is **permissionless**: runs pump.fun `sweep_creator_fee` +
  `collect_creator_fee_v2`; only the `--fee-wallet` (any ECDSA wallet) pays gas.
  SOL lands in the vault.
- `withdraw-sol` is a **Falcon-512-signed** withdrawal verified on-chain by the
  Vector program. Only the holder of `keys/<COIN>.key` can ever get the SOL out.
- Works the same pre- and post-graduation to PumpSwap.
- `qrt claim` is for **tokens** sitting in the vault (deposits), not fee SOL.

---

## 2. Architecture in one paragraph

Blueshift's **Vector** program (vendored at `vendor/vector/`) verifies
**Falcon-512 (FIPS-203)** signatures on-chain. A PDA derived from your Falcon
public key + the deployed program ID is initialized as a "vault" holding a
one-time-signature nonce state. The CLI builds every privileged pump.fun
interaction as **Solana V1 transactions**: a plain wallet pays, and the vault PDA
side is authorized by a Falcon signature committed to a chain digest. The pump.fun
launch itself needs no Falcon signature at all (the vault is only the `creator`
address field); signatures are required only later for vault actions
(`withdraw-sol`, `claim`, `deposit`).

Key addresses on the reference deployment (mainnet, 2026):

| Item | Value |
|---|---|
| Vector program (as deployed by the operator) | `EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m` |
| Upgrade authority of that program | operator's deploy wallet `G3aWJsdtrRT12HnC9R2BVoyErQbtGXseaM9c2xt1MJUJ` |
| Operator's vault (their `$QC` launch) | `ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC` |
| Pump.fun program as coded | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` |
| Mayhem / AMM-v2 program as coded | `MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e` |

> ⚠️ **Do not reuse `keys/program-keypair.json` from this repo.** It is in the
> repo directory but is **not private** for you — its secret has been public
> (git-ignored, never committed, but still shared with the operator). For your own
> deployment generate a **fresh** program keypair (see §5, path A).

---

## 3. Two deployment paths

### A. Run your own Vector program — **recommended**

Full sovereignty: your own program ID, your own upgrade authority, no dependence
on the operator. The operator's program is live on mainnet today; yours can be
bought for ~3.0 SOL in rent+fees and deployed in minutes with the recipe below.
Also required if you want your coins on a cluster where the operator's program is
not deployed.

### B. Reuse the operator's already-deployed program

Only acceptable if the launchpad is willing to trust the operator, because
**whoever holds the program's upgrade authority (`G3aW…`) can upgrade the program
code** that verifies your Falcon signatures. Fine for a pilot; not fine for a
production launchpad. Path A removes that trust entirely.

---

## 4. Prerequisites

- **Node.js ≥ 22** and the repo's `npm install`.
- **Rust** with `cargo`; **Solana/Agave CLI ≥ 4.x** — needed for the SBF build
  (`cargo-build-sbf`) and `solana program deploy`. Note:
  - Older CLI 1.18.x **cannot load sbpf v3 ELFs** (`ELF error: Offset or value is
    out of bounds`). Use an Agave 4.x CLI.
  - The build must be SBPF **v0 / `--arch v0`**, not the v3 default of
    `cargo-build-sbf` 4.4+ (see §5; the v3 default fails to link the dynamic
    syscalls Vector's dependencies call). If you instead build/deploy an sbpf-v3
    variant, the deploying CLI must accept it (Agave 4.1.2+ verified for the
    operator's mainnet ELF).
- A funded ECDSA wallet per environment: the **program deployer + upgrade
  authority** (one-time) and a **fee wallet** for runtime gas
  (default `~/.config/solana/id.json` / `$FEE_WALLET`).
- A good RPC endpoint for mainnet ops (`--rpc` or `$RPC_URL`); the public
  `api.mainnet-beta.solana.com` works but rate-limits under load.
- For building the CLI you need nothing special: `tsx` is installed by `npm install`.

---

## 5. One-time setup: build + deploy the program (path A)

```bash
# 5.1  Fresh program keypair for YOUR deployment
solana-keygen new --no-bip39-passphrase -o keys/<yourbrand>-program.json
# (do NOT use the repo's keys/program-keypair.json — its secret is shared)

# 5.2  Point the vendored program + the TS SDK at your program ID
bash scripts/set-program-id.sh keys/<yourbrand>-program.json
#   Rewrites programs/vector/src/lib.rs (declare_id!) and the SDK's
#   sdk/ts/src/scheme.ts PROGRAM_ID, so the compiled program and the CLI must agree.

# 5.3  Build the ELF
bash scripts/build-program.sh
#   → vendor/vector/target/deploy/vector.so
#   Uses  cargo build-sbf --arch v0  (required: 4.4+ defaults to SBPF v3 which
#   fails to link the dynamic syscalls the dependencies call).

# 5.4  Deploy (upgradeable), Agave CLI 4.x
solana program deploy \
  vendor/vector/target/deploy/vector.so \
  --program-id keys/<yourbrand>-program.json \
  --fee-payer <DEPLOY_WALLET>.json \
  --with-compute-unit-price 10000 \
  -u mainnet-beta

# 5.5  Sanity check
solana program show keys/<yourbrand>-program.json -u mainnet-beta
```

Realistic costs (mainnet, late 2026): ProgramData rent for a ~0.6 MB ELF
≈ **2.997 SOL** + program account ≈ 0.0008 SOL + fees ≈ **≈3.00 SOL** one-time.
Record the ELF's SHA-256 for audit.

**If a multi-write deploy dies midway, resume, don't restart:** Agave prints the
buffer keypair's mnemonic + address; recreate that buffer keypair file
(PBKDF2-SHA512 over `mnemonic + "mnemonic"`, take 32 bytes as the ed25519 seed),
verify with `solana-keygen pubkey`, then re-run the deploy with `--buffer <file>`,
and delete the buffer file afterwards. Full recipe: `MAINNET-DEPLOY.md` §2.

After this you also get a free **sanity deploy on devnet** (same keypair, same
program ID, different cluster) to rehearse the per-coin flow with fake SOL.

### If you choose path B (reuse operator's program)

Skip §5 entirely. The CLI's `PROGRAM_ID` already points at
`EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m` (imported from the vendored SDK),
which is live on mainnet and devnet. Nothing else changes.

---

## 6. Per-coin launch runbook

Run once per coin. Each coin gets its **own Falcon keypair → own vault PDA → own
independent creator**, so one coin's key never touches another.

```bash
export RPC=https://api.mainnet-beta.solana.com          # or your paid RPC
export FEE_WALLET=~/path/to/fee-wallet.json             # any funded ECDSA wallet

# 0.  Back up the new secret key OFF-MACHINE before touching the cluster.
#     Losing keys/<COIN>.key loses that coin's vault (fees, deposits) forever.

# 1.  Generate the Falcon keypair; keygen prints the derived vault PDA + fingerprint
tsx src/cli.ts keygen --out keys --name <COIN>

# 2.  Initialize the vault on-chain (fee wallet pays ~0.0062 SOL rent)
tsx src/cli.ts init --key keys/<COIN>.pub --rpc $RPC --fee-wallet $FEE_WALLET

# 3.  Metadata JSON: upload {name, symbol, description, image, socials…} to
#     IPFS/Arweave/CDN → that URL is the --uri below.
#     The on-chain create only takes name+symbol+uri; everything visual lives in
#     the JSON. (pump.fun banner is NOT settable on-chain — set it on the website.)

# 4.  Launch. creator = vault PDA; fee wallet signs/pays (~0.03 SOL rent).
#     creator_fee_bps = Option(0) → pump.fun standard fee schedule; no dev buy.
tsx src/cli.ts launch --key keys/<COIN>.pub --coin-name "<NAME>" \
  --symbol "<TICKER>" --uri <METADATA_URL> --rpc $RPC --fee-wallet $FEE_WALLET --yes

# 5.  Verify (must print: Coin creator: <vault PDA> (this vault); mint+freeze None)
tsx src/cli.ts inspect --key keys/<COIN>.pub --mint <MINT> --rpc $RPC
```

**Stop points / rollback:**

| Stopped after | Spent | Consequence |
|---|---|---|
| keygen | 0 | keys offline only |
| init | ~0.0062 SOL | vault exists, empty, no coin — harmless |
| launch | ~0.03 SOL | **coin is live, irreversible** (mint/freeze authority renounced by design) |

**Devnet rehearsal:** same commands with `--rpc https://api.devnet.solana.com` and a
test wallet. The full flow (init → launch → collect-fees → withdraw-sol) was
executed end-to-end in the operator's devnet run (`DEVNET-LAUNCH.md`).

**Custom fee/dev-buy tuning:** the current CLI launches with pump.fun's standard
fee schedule (`creator_fee_bps Option(0)`) and no dev buy. If the launchpad wants
an elevated creator fee share or a dev buy, extend `src/actions.ts`
(`buildCreateV2`) — the pump IDL (`vendor/vector/…/pump.json` provenance comment in
`src/pump.ts`) exposes those fields.

---

## 7. Operating a launched coin

| Command | Signed by | Effect |
|---|---|---|
| `inspect --key keys/<COIN>.pub [--mint <MINT>]` | nobody | program/vault status, coin creator check, balances |
| `collect-fees --key keys/<COIN>.pub --mint <MINT>` | fee wallet only | permissionless: pump-fun sweep + collect into the vault |
| `withdraw-sol --secret keys/<COIN>.key --to <WALLET> --amount <SOL>` | fee wallet + Falcon | SOL out of the vault to a normal wallet |
| `claim --secret keys/<COIN>.key --mint <MINT> --to <WALLET> --amount <AMOUNT>` | fee wallet + Falcon | claim **tokens** deposited to the vault |
| `deposit --key keys/<COIN>.pub --mint <MINT> --amount <AMOUNT>` | fee wallet | deposit tokens into the vault |
| `program-id` | nobody | print the program ID the CLI is compiled against |

Notes:

- `collect-fees` can be run by **anyone** (it always pays *out* to the coin's
  creator = the vault), which is why no wallet compromise can move creator fees —
  only the Falcon key can exit the vault.
- Both Falcon actions are **pre-signed** and expire: they carry a nonce and a
  `--valid-slots 300` window; a transaction that lands too late fails safely
  without spending anything. Re-run to re-sign.
- After a launch, confirm the creator really is your vault with `inspect --mint
  <MINT>` (`(this vault)` vs `(NOT this vault)`).

---

## 8. Security & key management (the whole point)

1. **`keys/<COIN>.key` is the coin's master key.** It is the only path to fees,
   deposits and any vault-controlled action. Back it up encrypted, off-machine,
   **before** `init`. Losing it is unrecoverable — unlike a wallet, nothing else
   in the world can sign for the vault.
2. **One keypair per coin.** Do not reuse one Falcon key across coins; per-coin
   keys keep a compromise bounded and are free (`keygen`).
3. **The vault PDA itself never holds a secret key** — it's derived from the Falcon
   public key + program ID, which is exactly why pump.fun UIs can't interact with
   it and why only the Vector program can authorize its actions.
4. **Upgrade authority** of *your* program (path A) is the one remaining ECDSA
   privilege: with it someone could change the verification code. Keep that wallet
   cold and separate from the fee wallet; consider a multisig or (after you are
   confident) surrendering upgradeability permanently.
5. **Fee wallet** (`$FEE_WALLET`) has no special vault powers — it only spends gas
   and signs the launch tx. A drained fee wallet costs you nothing but gas.
6. Audit anchors to record per coin/deploy: program ELF SHA-256, Falcon
   fingerprint (first 16 hex chars printed by `keygen`), vault PDA, init/launch
   tx signatures.

---

## 9. Flag reference (`qrt`)

```
qrt keygen        [--out keys] [--name falcon]
qrt init          --key keys/falcon.pub
qrt launch        --key keys/falcon.pub --coin-name <NAME> --symbol <TICKER> --uri <METADATA_URL> [--yes]
qrt collect-fees  --key keys/falcon.pub --mint <MINT>
qrt withdraw-sol  --secret keys/falcon.key --to <WALLET> --amount <SOL> [--valid-slots 300] [--yes]
qrt inspect       --key keys/falcon.pub [--mint <MINT>]
qrt deposit       --key keys/falcon.pub --mint <MINT> --amount <AMOUNT>
qrt claim         --secret keys/falcon.key --mint <MINT> --to <WALLET> --amount <AMOUNT> [--valid-slots 300] [--yes]
qrt program-id

Common: --rpc <URL> (default $RPC_URL or devnet)
        --fee-wallet <PATH> (default $FEE_WALLET or ~/.config/solana/id.json)
```

---

## 10. Verification checklist (per environment)

- [ ] Node ≥ 22, `npm install`, `npx tsx src/cli.ts program-id` prints YOUR program ID
- [ ] Program deployed; `solana program show <ID>` matches; ELF SHA-256 recorded
- [ ] Vault `init` confirmed; `inspect` shows `Initialized: yes` + your fingerprint
- [ ] `launch` succeeded; `inspect --mint <MINT>` prints `Coin creator: <vault> (this vault)`
- [ ] Mint & freeze authority `None` (also verifiable raw: `getAccountInfo` mint bytes, options at offsets 0 and 46 = 0)
- [ ] `collect-fees` dry cycle on a tiny amount; `withdraw-sol` lands in the target wallet
- [ ] `keys/<COIN>.key` exists OFF-MACHINE in two places; on-disk copies removed from CI runners

---

*Questions this doc doesn't answer are best answered by `src/cli.ts` (command
surface), `src/actions.ts` + `src/pump.ts` (transaction construction), and
`src/vault.ts` (nonce/digest lifecycle). The vendored upstream reference is
Blueshift's Vector: `vendor/vector/Readme.md`.*
