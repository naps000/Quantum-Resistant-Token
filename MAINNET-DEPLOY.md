# QRT Mainnet Deployment Runbook

**Status: STAGED — do not run without explicit go from the owner.**

Everything below was verified against the devnet launch (`DEVNET-LAUNCH.md`) and live mainnet
RPC reads. The other agent reading this file should follow steps 1→7 in order. Pump.fun launch
is the **final** step, by design: the vault PDA must exist before `create_v2` names it creator.

---

## 0. Fixed facts (verified)

| Item | Value |
|---|---|
| Program address (reused from devnet) | `EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m` |
| Program keypair file | `keys/program-keypair.json` (pubkey confirmed = above) |
| Deploy ELF | `vendor/vector/target/sbpfv3-solana-solana/release/vector.so` |
| ELF size | 589,824 bytes |
| ELF sha256 | `4F0AE349D926EFF0AB1C615AAB61FBB57842885A3913E48EEDE3DF42B51F7E1E` |
| **Deploy toolchain (emphasized)** | **Aw4m / EVO web3.js toolchain** — see the §2 callout; the PATH `solana` 1.18.26 CLI **cannot** deploy this sbpf-v3 ELF (fails pre-tx) |
| Deploy/fee wallet + upgrade authority | `G3aWJsdtrRT12HnC9R2BVoyErQbtGXseaM9c2xt1MJUJ` |
| Wallet keypair file | `~/.config/solana/evo-deployer.json` |
| Wallet mainnet balance (checked) | 4.9769843210 SOL — topped up; ≥ 4.35 SOL target ✔ met |
| Program on mainnet | not deployed (address free, slot 478198350) |
| Devnet twin | `EuyAVcz…` deployed + vault `ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC` |
| Falcon key (vault credential) | `keys/falcon.key` (SECRET) / `keys/falcon.pub` |
| Pump.fun program | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` (mainnet, as coded) |
| Mayhem/AMM-v2 program | `MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e` (as coded) |

**Cost breakdown (approx.)**
- Program rent-exempt: `6960 × (128 + 589,824)` ≈ **4.1057 SOL**
- Program account (36 B) + fees ≈ 0.002 SOL
- Vault init (1100 B data ≈ 0.0085 SOL rent) + fees ≈ 0.01 SOL
- `create_v2` (mint + two Token-2022 accounts + metadata) ≈ 0.03 SOL

**Total ≈ 4.13–4.15 SOL.** Wallet has 3.178 → fund to **≥ 4.35 SOL** for headroom.

---

## 1. Pre-flight

```powershell
# hash must equal 4F0AE349…F7E1E
Get-FileHash vendor/vector/target/sbpfv3-solana-solana/release/vector.so -Algorithm SHA256
solana-keygen pubkey keys/program-keypair.json     # EuyAVcz…
solana balance G3aWJsdtrRT12HnC9R2BVoyErQbtGXseaM9c2xt1MJUJ --url mainnet-beta   # ≥ 4.35 SOL
```

**BACKUP `keys/falcon.key` first** (copy off-machine / encrypted store). Losing it loses the
creator vault forever — it controls fee collection, deposits/claims, and the coin's creator.

## 2. Deploy the Vector program

> ## ⚠️ VALIDATOR / TOOLCHAIN TO USE ON MAINNET — READ BEFORE DEPLOYING
>
> The devnet twin proves the chain accepts this ELF — but only ONE toolchain here can
> actually push it. Using the wrong one wastes no SOL (it fails before any transaction),
> but wastes a run.
>
> | Tool on this machine | Version | Verdict for this deploy |
> |---|---|---|
> | `solana` CLI (`C:\Users\napol\solana-release\bin`) | **1.18.26** | ❌ **REFUSES this sbpf-v3 ELF locally** (`Error: ELF error: Offset or value is out of bounds`) **before any tx is sent** — fails at pre-submission validation; wallet is untouched, nothing is spent |
> | Agave suite (`agave-validator`, `agave-install`, `agave-ledger-tool`, `agave-watchtower`, same dir) | **4.1.2** | ❌ These are **node-operator / validator binaries**, NOT a program-deploy CLI — do not reach for them when a "newer validator" is needed for a deploy |
> | **`Aw4m` toolchain (EVO Node.js + `@solana/web3.js`, `C:\Users\napol\EVO`)** | web3.js scripts | ✅ **THE toolchain that deployed this exact sbpf-v3 ELF on devnet as `EuyAVcz…` and on mainnet as `Aw4m`.** All mainnet deploys go through it (loader-v3 Create/Write/Deploy tx sequences, patterns in `C:\Users\napol\EVO\scripts\initialize-mainnet*.cjs`, `close-mainnet-program.cjs`) |
>
> **Rule for the other agent: never attempt this deploy with the 1.18.26 `solana program deploy`
> command below — it is kept only as documentation of the verified preflight failure.
> Deploy via the Aw4m/EVO web3.js toolchain. Reads (`balance`, `program show`, keygen)
> on the 1.18.26 CLI with `--url mainnet-beta` remain fine.**

```powershell
cd C:\Users\napol\qrt\Quantum-Resistant-Token
solana program deploy vendor/vector/target/sbpfv3-solana-solana/release/vector.so `
  --program-id keys/program-keypair.json `
  --keypair $HOME\.config\solana\evo-deployer.json `
  --upgrade-authority $HOME\.config\solana\evo-deployer.json `
  --url mainnet-beta
```

- Upgradeable, authority = evo-deployer (same as devnet). No `--with-role` needed.
- Verify: `solana program show EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m --url mainnet-beta`
  → authority `G3aW…`, data length ≈ 589,860.
- If deploy fails mid-way: the program account exists but must be funded in a follow-up
  deploy; retry the same command (balance is only the gap at that point).

## 3. Init the vault (PDA + Falcon-512 key)

Reuse the devnet Falcon key → the vault address is the **same string** (`ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC`) because PDA seeds = falcon pubkey + `EuyAVcz…`.

```powershell
npx tsx src/cli.ts init `
  --key keys/falcon.pub `
  --rpc https://api.mainnet-beta.solana.com `
  --fee-wallet $HOME\.config\solana\evo-deployer.json
```

- Verify: `npx tsx src/cli.ts inspect --key keys/falcon.pub --rpc https://api.mainnet-beta.solana.com`
  → Initialized: yes; Vault: `ymzEyPy…`.

## 4. Metadata (name / symbol / logo)

On-chain create takes ONLY `name, symbol, uri`. Everything visual lives in the metadata JSON
the `uri` points to (pump.fun IPFS or any CDN; Arweave recommended for permanence):

```json
{
  "name": "<NAME>",
  "symbol": "<TICKER>",
  "description": "...",
  "image": "https://.../logo.png",
  "showName": true,
  "createdOn": "https://pump.fun",
  "twitter": "...", "telegram": "..." 
}
```

⚠️ PENDING from owner: ticker, name, logo URL, description, socials.
Then upload → get the JSON URL → that URL is the `--uri` argument.

## 5. Launch on Pump.fun (FINAL step)

```powershell
npx tsx src/cli.ts launch `
  --key keys/falcon.pub `
  --coin-name "<NAME>" --symbol "<TICKER>" --uri "<METADATA_URL>" `
  --rpc https://api.mainnet-beta.solana.com `
  --fee-wallet $HOME\.config\solana\evo-deployer.json --yes
```

Internals (all verified on devnet):
- `create_v2` via `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`: mayhem `false`, cashback
  `false`, `creator_fee_bps = Option(0)` (standard fee schedule), no dev buy.
- `creator` = vault PDA `ymzEyPy…` (address-only field); the **funding/signing user** is
  `G3aW…` (evo-deployer). Fee wallet pays mint ATA + bonding-curve ATA rent.
- **Mint-authority renunciation is baked into the SAME create transaction**: mint authority and
  freeze authority are set to `None` at creation, exactly as on devnet.

## 6. Post-deploy verification

```powershell
npx tsx src/cli.ts inspect --key keys/falcon.pub --mint <MINT> --rpc https://api.mainnet-beta.solana.com
# Creator: ymzEyPy… (this vault); mint authority ×2 renounced; Token-2022; 1 B supply, 6 dp
```

Renunciation proof via RPC (data offsets: mintAuthorityOption @0, freezeAuthorityOption @46):

```powershell
$acct = <MINT>; $ds = @{ offset=0; length=82 }
Invoke-RestMethod -Method Post -Uri 'https://api.mainnet-beta.solana.com' -ContentType 'application/json' `
  -Body (@{jsonrpc='2.0';id=1;method='getAccountInfo';params=@($acct,@{encoding='base64';dataSlice=$ds})} | ConvertTo-Json -Depth 6)
# bytes 0 and 46 must be Option=0 (None)
```

## 7. Banner (website-only caveat)

The token-page **banner is NOT settable in the create transaction** — pump.fun renders it from
the token's profile page on the website after launch. Upload it there manually.

---

## Rollback / stop points

| Stop after | Safe? | Remedy |
|---|---|---|
| 1 only | yes | nothing spent except fees |
| 2 (deploy) | yes | program exists, no vault; can `close` to refund rent if abandoning |
| 3 (init) | yes | vault exists, empty; no coin |
| 4 | n/a | nothing on-chain |
| 5 (launch) | **no** | coin is live; mint authority already renounced by design |

Program close authority = `G3aW…` via evo-deployer keypair; keep that key secure.
