# QRT Mainnet Deployment Runbook

**Status: STEPS 1–2 COMPLETE ON MAINNET (program deployed + vault initialized, verified). Steps 3–4 (metadata + pump.fun launch) await owner's ticker/name/logo and explicit go.**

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
| **Deploy toolchain (emphasized)** | **Agave CLI 4.1.2** (`C:\Users\napol\solana-cli\solana-release\bin\solana.exe`, reports `solana-cli 4.1.2 (src:…, client:Agave)`) — the only binary on this machine that accepted the sbpf-v3 ELF. Used for the mainnet deploy 2026 (slot 478204551) |
| Deploy/fee wallet + upgrade authority | `G3aWJsdtrRT12HnC9R2BVoyErQbtGXseaM9c2xt1MJUJ` |
| Wallet keypair file | `~/.config/solana/evo-deployer.json` |
| Wallet mainnet balance | 4.977 SOL pre-deploy → **1.974 SOL** post-deploy (spent ≈ **3.0025 SOL total**) |
| Program on mainnet | **DEPLOYED & live** — ProgramData `GCkPhK3UvGgGXhgKCZHJtww4nQpVRX6sgVgpzhzUwkvC`, deployed slot 478204551, data length 589,824 B |
| Vault on mainnet | **INITIALIZED** — `ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC`, nonce set, rent 0.00623824 SOL |
| Devnet twin | `EuyAVcz…` deployed + vault `ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC` |
| Falcon key (vault credential) | `keys/falcon.key` (SECRET) / `keys/falcon.pub` |
| Pump.fun program | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` (mainnet, as coded) |
| Mayhem/AMM-v2 program | `MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e` (as coded) |

**Cost breakdown (actuals from the completed mainnet deploy)**
- ProgramData rent: `getMinimumBalanceForRentExemption(589,869)` = **2.997184760 SOL** (exactly what `GCkPhK…` holds; ≈ 5,079 λ/B current mainnet rate — the old 6,960 λ/B estimate was dated)
- Program account (36 B): 833,120 λ ≈ 0.0008 SOL
- Deploy fees (attempt 1 partial + resumed attempt 2, cu-price 10,000): ≈ 0.0005 SOL
- Wallet total spent: 4.977 → 1.9745 SOL = **≈ 3.0025 SOL**
- Vault init rent: 0.0062 SOL · future `create_v2` (mint + 2 Token-2022 ATAs + metadata) ≈ 0.03 SOL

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

> ## ⚠️ VALIDATOR / TOOLCHAIN USED ON MAINNET — WHAT ACTUALLY WORKED
>
> | Tool on this machine | Version | Verdict for this deploy |
> |---|---|---|
> | `solana` CLI on PATH | **1.18.26** | ❌ **REFUSES this sbpf-v3 ELF locally** (`Error: ELF error: Offset or value is out of bounds`) **before any tx is sent** — fails pre-submission, wallet untouched. Reads only. |
> | **`C:\Users\napol\solana-cli\solana-release\bin\solana.exe`** | **4.1.2, client:Agave** | ✅ **THE deploy CLI.** Reported as `agave-validator`-era suite in an earlier note — wrong: the same directory's `solana.exe` is the (renamed) Agave CLI and it deployed this exact ELF on mainnet (slot 478204551). Use **this binary** for every deploy. |
> | EVO Node + `@solana/web3.js` (`C:\Users\napol\EVO\scripts\`) | web3.js 1.95.4 | ⚠️ loader-v3 **fallback only** — not needed; kept as documented fallback (`initialize-mainnet*.cjs`, `close-mainnet-program.cjs`). |
>
> **Rule for the other agent: NEVER call `solana.exe keygen …` as a compound ("solana.exe
> keygen" subcommand form is unknown in 4.x) — the keygen binary is `solana-keygen.exe`
> in the same dir. Always pass `--url mainnet-beta`.**

**Deploy command (exact, verified working):**

```powershell
& 'C:\Users\napol\solana-cli\solana-release\bin\solana.exe' program deploy `
  vendor/vector/target/sbpfv3-solana-solana/release/vector.so `
  --program-id keys/program-keypair.json `
  --fee-payer C:\Users\napol\.config\solana\evo-deployer.json `
  --with-compute-unit-price 10000 `
  --url mainnet-beta
```

- Upgradeable, authority = evo-deployer (same as devnet). Verified post-deploy:
  ProgramData `GCkPhK3UvGgGXhgKCZHJtww4nQpVRX6sgVgpzhzUwkvC`, authority `G3aW…`,
  data length 589,824, slot 478204551, buffer account closed (merged).

**If the deploy dies with "N write transactions failed" — RESUME, don't restart:**
Agave prints the ephemeral **buffer keypair's 12-word mnemonic + the buffer address**.
1. Derive the keypair locally (no TTY needed), Python + PyNaCl:
   `seed = hashlib.pbkdf2_hmac("sha512", mnemonic.encode(), b"mnemonic"+b"", 2048)` →
   `ed25519 seed = seed[:32]` → write `[priv(32) + pub(32)]` ints to `buffer-ephemeral.json`.
   (This mirrors BIP39 with NO passphrase / `--no-bip39-passphrase`.)
2. Verify: `.\solana-keygen.exe pubkey buffer-ephemeral.json` == printed buffer address.
3. Re-run the deploy command **plus `--buffer C:\Users\napol\buffer-ephemeral.json`** —
   it finishes funding, merges the buffer into the program account, closes the buffer.
4. `solana-keygen recover` in 4.x takes `prompt:`/`ASK`/file args, NOT a raw mnemonic;
   its old recover flags (`--no-bip39-passphrase --force`) no longer apply — use step 1.
5. Delete `buffer-ephemeral.json` after success (temp signer, buffer is closed).

## 3. Init the vault (PDA + Falcon-512 key) — ✅ DONE 2026

Reuse the devnet Falcon key → the vault address is the **same string** (`ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC`) because PDA seeds = falcon pubkey + `EuyAVcz…`.

**Executed:** init tx `4Y1dGiMiHgsFtwPPRX4hxsJpqUGBJoFUMJgLBigYYFkZj246eUDi35TjNw1ygjAAu1DNUJM3ZJjoc6wNWQkWMsJP`; inspect confirms `Initialized: yes`, nonce `946dd3c6…859a5`, rent 0.00623824 SOL.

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
