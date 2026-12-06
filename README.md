# Quantum Resistant Token

Falcon-512 post-quantum vaults for Solana tokens, built on Blueshift's [Vector](https://github.com/blueshift-gg/vector) program.

## TL;DR

- **What it is:** a vault for any SPL or Token-2022 token, including Pump.fun coins. Tokens in the vault can only move with a **Falcon-512** signature, a NIST post-quantum scheme.
- **How fees work:** a normal Solana wallet (Phantom, Solana CLI) pays the fees and submits transactions. It cannot move vault tokens or change a claim, because the Falcon signature covers the whole transaction.
- **What's in the repo:** the `qrt` CLI (`keygen`, `inspect`, `init`, `deposit`, `claim`), scripts to build and deploy Vector under your own program ID, and offline tests.
- **What it is not:** it does not make the token itself quantum-resistant. Tokens in normal wallets, the launchpad's bonding curve and DEX pools still use Ed25519.
- **Status:** experimental and **unaudited**. Vector's own README says the program is undeployed. Use devnet and small amounts only.

## How it works

```
 Holder's device               Fee wallet (Ed25519)            Vector program
 ───────────────               ────────────────────            ──────────────
 Falcon-512 secret key  ──►    builds + pays for tx    ──►     Advance: verify Falcon sig,
 signs the claim digest        cannot alter contents           move nonce
                                                               Passthrough: vault PDA signs
                                                               TransferChecked ──► recipient
```

1. A Falcon-512 public key (897 bytes) is registered with Vector. Its **vault** is the PDA `["vector", 4, sha256(pubkey)]`.
2. The vault PDA owns an ordinary associated token account for your mint. Anyone can deposit into it.
3. To claim, the holder signs `"vector:" || digest` with the Falcon key. The digest covers every instruction, the fee payer, the vault's nonce and an expiry slot.
4. The fee wallet submits `[create recipient token account, Advance, Passthrough(TransferChecked)]` in a V1 transaction. Vector checks the signature (about 170K compute units), advances the nonce so the claim cannot be replayed, and signs the transfer as the vault.

| Part | Signature | Quantum-resistant? |
| --- | --- | --- |
| Tokens inside a vault | Falcon-512 | Yes |
| Fee wallet | Ed25519 | No, but it can only lose the SOL it holds |
| Mint with mint and freeze authority revoked | None | Yes, there is no key |
| Tokens in normal wallets | Ed25519 | No |
| Vector program while upgradeable | Upgrade authority (Ed25519) | No: make it immutable (see Deploy) |

## Repository layout

```
src/
  cli.ts        qrt command-line tool
  vault.ts      vault address, init, deposit and claim builders
  keys.ts       Falcon key files: generate, read, check, fingerprint
  token.ts      SPL Token / Token-2022 helpers (TransferChecked, ATA)
  vector.ts     what we use from the Vector SDK
test/           offline tests (no validator needed)
scripts/        set-program-id, build-program, deploy, local-validator
vendor/vector   Blueshift Vector, git submodule pinned to 4b31a5d
```

## Requirements

- Node.js 22+
- For building and deploying the program: Rust, the [Solana / Agave CLI](https://docs.anza.xyz/cli/install) 4.2.2 or later (V1 transactions), and `cargo-build-sbf`

## Setup

```bash
git clone --recurse-submodules https://github.com/naps000/Quantum-Resistant-Token
cd Quantum-Resistant-Token
npm install
npm test          # offline: keys, vault address, claim signature checks
```

Already cloned without submodules? Run `git submodule update --init`.

## Deploy the program

Vector's upstream program ID (`vectorcLB...`) is not deployed, and only Blueshift holds its keypair. You deploy your own copy under your own ID.

```bash
# 1. A program keypair (keys/ is git-ignored)
solana-keygen new -o keys/program-keypair.json

# 2. Write its ID into the vendored program and SDK
scripts/set-program-id.sh keys/program-keypair.json

# 3. Build
scripts/build-program.sh

# 4a. Local: run a validator with the program loaded
scripts/local-validator.sh            # then use --rpc http://localhost:8899

# 4b. Devnet
scripts/deploy.sh devnet keys/program-keypair.json

# 5. After testing, make it immutable so nobody can replace the code
solana program set-upgrade-authority <PROGRAM_ID> --final --url devnet
```

Check the ID the CLI uses with `npm run qrt -- program-id`.

## Launch the token on Pump.fun

1. Create the coin on Pump.fun from your normal wallet.
2. On Solscan or Orb, confirm the mint shows mint authority **none** and freeze authority **none**. Pump.fun sets both.
3. Use the mint address with `--mint` below. Token and Token-2022 mints both work. Token-2022 mints with a transfer hook are not supported yet.

## Use a vault

Flags shared by every command: `--rpc <URL>` (default `$RPC_URL`, else devnet) and `--fee-wallet <path>` (default `$FEE_WALLET`, else `~/.config/solana/id.json`).

```bash
# Generate a Falcon keypair: keys/falcon.key (secret, 0600) + keys/falcon.pub
npm run qrt -- keygen

# Register the vault (the fee wallet pays rent)
npm run qrt -- init --key keys/falcon.pub

# Deposit tokens from the fee wallet's token account
npm run qrt -- deposit --key keys/falcon.pub --mint <MINT> --amount 1000000

# Check the vault: address, fingerprint, nonce, balance
npm run qrt -- inspect --key keys/falcon.pub --mint <MINT>

# Claim to any wallet (asks you to type "claim"; --yes skips the prompt)
npm run qrt -- claim --secret keys/falcon.key --mint <MINT> --to <WALLET> --amount 250000
```

A claim expires after `--valid-slots` slots (default 300, about two minutes). If it does not land in time, sign a new one.

## Verify a vault (for holders)

Everything can be checked on-chain without trusting this repo's operator:

1. **The program:** on an explorer, the Vector program's upgrade authority shows **none**, so its code cannot change.
2. **The address:** `qrt inspect --key your.pub` derives the vault from your public key alone. It must match the address holding your tokens.
3. **The owner:** your tokens sit in a token account whose owner is that vault address, not a normal wallet.
4. **A test claim:** deposit a small amount, claim it back, and confirm it arrives.

`inspect` only ever needs the **public** key. It refuses a secret key file and tells you so.

## Security notes

- **Unaudited.** Neither this repo nor Vector lists an audit. Do not hold meaningful value until both are audited.
- **Lost Falcon key = lost tokens.** There is no recovery. Back up `falcon.key` offline.
- **Keep the secret key off networked machines where you can.** Today `claim` signs and sends on one machine. Splitting signing onto an offline device is a planned improvement.
- **Make the program immutable** after testing. While it is upgradeable, the upgrade key can drain every vault.
- **Claimed tokens lose protection.** Once in a normal wallet, they are back under Ed25519.
- **Marketing:** "no admin keys, with an optional post-quantum vault" is accurate. "Quantum-resistant token" is not.

## Roadmap

- [ ] Deploy and test end to end on devnet
- [ ] Offline signing: export an unsigned claim, sign on an air-gapped device, submit from the fee wallet
- [ ] "Verify my vault" web page (public key in, address and balance out)
- [ ] Audit
- [ ] Follow Solana's native post-quantum signatures, which the Solana Foundation targets for mainnet by March 2027

## Credits and license

[Vector](https://github.com/blueshift-gg/vector) is by Blueshift, MIT-licensed, and vendored unmodified as a submodule (`scripts/set-program-id.sh` edits only its program ID locally). This repository has no license yet; add one before accepting contributions.
