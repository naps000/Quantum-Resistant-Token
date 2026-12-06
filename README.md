# Quantum Resistant Token

Created by [Naps000](https://github.com/naps000). Website: [qubitsol.io](https://qubitsol.io). Live on devnet: [Qubit Test ($QT)](https://qubitsol.io/devnet), see [DEVNET-LAUNCH.md](DEVNET-LAUNCH.md). Mainnet: the Vector program and Falcon vault are live (see [MAINNET-DEPLOY.md](MAINNET-DEPLOY.md)); the coin **Qubit Cat ($QC)** launches on Pump.fun soon.

A Pump.fun launch on Solana whose **creator is a Falcon-512 post-quantum vault**, built on Blueshift's [Vector](https://github.com/blueshift-gg/vector) program.[^vector] No dev bag: the deployer holds no tokens.

## TL;DR

- **The idea:** the coin's on-chain creator is a vault that only answers to a **Falcon-512** signature, a NIST post-quantum signature scheme.[^nist][^falcon] The deployer holds **no tokens**.
- **What that protects:** the **creator's earnings and controls**. Pump.fun pays creator fees only to the creator address, and setting up fee sharing needs the creator's signature.[^pumpdocs] With a Falcon vault as creator, fees can only land in the vault, and only the Falcon key can move them out or sign as the creator. A leaked wallet or a future quantum computer has nothing to steal.
- **How fees work:** a normal Solana wallet (Phantom, Solana CLI) pays for the launch and every transaction. It holds no tokens and has no creator rights.
- **Who is not protected:** holders' own wallets and the Pump.fun bonding curve and pools stay on Ed25519 until Solana's own post-quantum upgrade, targeted for mainnet by March 2027.[^solana-pq]
- **What's in the repo:** the `qrt` CLI (`keygen`, `init`, `launch`, `collect-fees`, `withdraw-sol`, `inspect`, `deposit`, `claim`), scripts to build and deploy Vector under your own program ID, offline tests, a **devnet simulation** that runs in GitHub Actions, and the token homepage in `site/`.
- **Status:** experimental and **unaudited**. Vector's own README says the program is undeployed.[^vector] Use devnet and small amounts only.

## Why a normal wallet is at risk (plain English)

Every Solana wallet is a lock and key. Your **address is your public key**, so everyone can see your lock. Solana keys use Ed25519, an elliptic-curve scheme.[^ed25519] Today, nobody can rebuild a private key from a public key. A large enough quantum computer running **Shor's algorithm** could.[^shor][^solana-pq]

Falcon-512 is a different kind of lock. It is built on lattice math, and no quantum algorithm is known that rebuilds its private key from its public key.[^nist][^falcon] Solana's two main validator client teams, Anza and Firedancer, both picked Falcon for Solana's own upgrade.[^solana-readiness][^jump]

```mermaid
flowchart LR
    subgraph today["Normal deployer: Ed25519"]
        A["Creator address = public key<br/>visible to everyone"] --> B["Quantum computer<br/>runs Shor's algorithm"]
        B --> C["Rebuilds the creator's private key"]
        C --> D["Attacker acts as the creator:<br/>claims and reroutes the fees"]
    end
    subgraph vault["Falcon creator vault"]
        E["Creator = a PDA<br/>it has no private key at all"] --> F["Only a Falcon-512 signature<br/>can act as the creator"]
        F --> G["No known quantum attack<br/>on lattice signatures"]
        G --> H["Nobody else can act as the creator"]
    end
```

The vault address is a **PDA** (program derived address). A PDA has no private key, so there is nothing for a quantum computer to crack. Jump Crypto calls PDAs inherently quantum safe for this reason.[^jump] The Vector program controls the PDA, and it only obeys a valid Falcon-512 signature.[^vector]

## Why put the creator in a vault

The deployer doesn't hold a bag, so there is no allocation to lock. What a deployer does keep is the creator role. Pump.fun stores the creator's address on the coin and pays creator fees only to that address: `sweep_creator_fee` and `collect_creator_fee_v2` are permissionless, but their destination is fixed.[^pumpdocs] Creating a fee-sharing config needs the creator's signature. With the vault as creator, fees can only land in the vault, and moving them out takes a Falcon signature.

```mermaid
flowchart TD
    Q["Attack on the creator:<br/>quantum computer, leaked key or phishing"]
    Q --> N["Creator = normal wallet"]
    Q --> F["Creator = Falcon vault"]
    N --> N1["Attacker signs as the creator"]
    N1 --> N2["Attacker drains the creator wallet<br/>and reroutes future fees"]
    F --> F1["Nothing to crack or phish:<br/>the vault is a PDA, the lock is Falcon-512"]
    F1 --> F2["Fees land in the vault;<br/>only the Falcon key moves them"]
```

## Independent of Pump.fun

The vault does not run on Pump.fun. It is a PDA of the Vector program and answers only to a Falcon-512 signature, so a compromise of Pump.fun's programs, keys or servers gives an attacker no way to move what is in the vault. One caveat: Pump.fun's own admin authority can reassign a coin's creator (`set_creator`, `admin_cto`), so a full Pump.fun admin compromise could redirect **future** creator fees. Anyone can sweep fees into the vault at any time, so keep it swept.

```mermaid
flowchart LR
    H["Attacker takes over Pump.fun"] --> C["Bonding curve and pools:<br/>reachable, price and liquidity hurt"]
    H -.->|"no path"| V["SOL in the creator vault:<br/>Vector PDA, Falcon-512 only"]
    H -.->|"no path"| M["Mint:<br/>mint authority is none"]
```

This protects the creator role, not the market. A Pump.fun breach would still affect liquidity and price for every holder.

## From the deployer's wallet to Pump.fun: the whole flow

```mermaid
flowchart TD
    W["1. Traditional wallet<br/>Phantom or Solana CLI, Ed25519<br/>pays fees, holds no tokens"]
    K["2. Falcon-512 keypair<br/>qrt keygen, made on the deployer's device<br/>falcon.key stays secret, falcon.pub is published"]
    P["3. PDA vault<br/>address from seeds: vector, 4, sha256 of falcon.pub<br/>qrt init registers it with Vector"]
    L["4. Launch on Pump.fun<br/>qrt launch: create_v2 with creator = vault<br/>no dev buy, mint and freeze authority none"]
    C["5. Creator locked<br/>creator fees can only be paid to the vault<br/>moving SOL out needs a Falcon signature"]
    V["6. Anyone verifies<br/>coin creator = published vault address"]

    W -->|"generate"| K
    K -->|"derive + register"| P
    W -->|"pays for the launch"| L
    P -->|"set as creator"| L
    L --> C
    C --> V
```

| Step | What you run | What happens | Quantum-resistant? |
| --- | --- | --- | --- |
| 1. Traditional wallet | Phantom or `solana-keygen new` | The deployer's fee wallet; holds no tokens | No; keep only SOL for fees in it |
| 2. Falcon keypair | `qrt keygen` | 897-byte public key, 1,281-byte secret key | Yes |
| 3. PDA vault | `qrt init --key keys/falcon.pub` | Vector stores the Falcon public key; the PDA becomes the vault | Yes, a PDA has no private key |
| 4. Pump.fun launch | `qrt launch` | `create_v2` with `user` = fee wallet, `creator` = vault; Pump.fun sets mint and freeze authority to none[^pumpdocs][^pumpfun] | The mint and creator role, yes; the bonding curve, no |
| 5. Creator locked | `qrt collect-fees`, `qrt withdraw-sol` | Anyone can sweep fees into the vault; only a Falcon signature moves SOL out | Yes |
| 6. Publish and verify | Share `falcon.pub` and the vault address | Anyone checks the coin's creator against the vault | Not applicable |

## How a vault withdrawal works

Moving SOL out of the vault, or any other action as the vault, is one Falcon-signed transaction. Every action is public on-chain.

```mermaid
sequenceDiagram
    autonumber
    participant H as Deployer's device<br/>Falcon secret key
    participant W as Traditional wallet<br/>pays fees
    participant V as Vector program
    W->>H: Vault nonce + action details<br/>e.g. withdraw 1 SOL to a wallet, expiry
    H->>H: Sign the transaction digest with Falcon-512
    H->>W: Falcon signature, 666 bytes
    W->>V: Send the transaction, fee paid by the wallet
    V->>V: Verify the Falcon signature<br/>check expiry, move the nonce
    V->>V: Passthrough, the vault PDA signs the withdrawal
    V-->>W: SOL arrives at the recipient
    Note over W,V: Changing the action breaks the signature.<br/>Resending an old one fails because the nonce moved.
```

The technical details:

1. A Falcon-512 public key (897 bytes) is registered with Vector. Its vault is the PDA `["vector", 4, sha256(pubkey)]`, where `4` is Falcon-512's scheme byte.[^vector]
2. The deployer signs `"vector:" || digest` with the Falcon key. The digest covers every instruction, the fee payer, the vault's nonce and an expiry slot.[^vector]
3. The fee wallet submits `[Advance, Passthrough(...)]` as a V1 transaction.[^v1] Vector checks the signature with Blueshift's `solana-falcon512` verifier (about 170K compute units), moves the nonce so the action cannot be replayed, and signs the inner instruction as the vault.[^vector][^falcon512-crate]

## Formal verification (Lean 4)

The Falcon-512 verifier that runs inside Vector, Blueshift's [`solana-falcon512`](https://github.com/blueshift-gg/solana-falcon512) 0.2.1 (the exact version Vector's `Cargo.lock` pins), ships machine-checked proofs written in the [Lean 4](https://lean-lang.org/) theorem prover: [`formal_verification/`](https://github.com/blueshift-gg/solana-falcon512/tree/0ee114f669c08bbaa37a607eb596db0214bd762f/formal_verification), Lean v4.15.0, core only, with no unproven steps (`sorry`).[^falcon512-lean]

| Proven in Lean | Checked by tests instead |
| --- | --- |
| Each speed optimisation in the Rust verifier computes the same value mod Q as the textbook formula | That the full 9-level NTT pipeline equals the textbook transform: Rust property tests, plus 1,000,000 PQClean-generated signatures with zero failures |
| Every intermediate value of the lazy NTT fits its u32 or u64 storage (no overflow) | Vector's own program logic (nonces, Passthrough, withdraw): its Rust test suite and this repo's simulation |
| Hash-to-point output is uniform mod Q | This repo's CLI and Pump.fun encoding: offline tests and the devnet simulation |
| Signature decoding is canonical: different coefficients never share bytes | |

The [Lean proofs workflow](.github/workflows/lean-proofs.yml) rebuilds these proofs on every push, so the green check shows they still hold for the exact commit this repo cites.

## What is and is not protected

```mermaid
flowchart LR
    subgraph safe["Quantum-resistant"]
        S1["Creator fees in the vault, and fee-sharing controls"]
        S2["The mint, with mint and freeze authority revoked"]
        S3["Vector program, once made immutable"]
    end
    subgraph exposed["Still Ed25519, until Solana's post-quantum upgrade (targeted March 2027)"]
        X1["Holders' wallets"]
        X2["SOL in the deployer's fee wallet"]
        X3["Pump.fun bonding curve and DEX pools"]
        X4["Vector program while it is still upgradeable"]
    end
```

| Part | Signature | Quantum-resistant? |
| --- | --- | --- |
| Creator role (fees, fee sharing) | Falcon-512 via the vault | Yes |
| Deployer's fee wallet | Ed25519 | No, but it holds no tokens and no creator rights |
| Mint with mint and freeze authority revoked | None | Yes, there is no key |
| Holders' wallets | Ed25519 | No |
| Vector program while upgradeable | Upgrade authority (Ed25519) | No: make it immutable (see Deploy) |

**Solana closes the rest of the gap.** The Solana Foundation is targeting mainnet for native post-quantum signatures by March 2027; they have run on a test cluster since October 2026.[^solana-pq] That upgrade brings the same kind of protection to everything in the exposed list, holders' wallets included, and lets programs such as Pump.fun move their keys over. This coin's creator gets there first.

**Honest wording for launch posts:** "No dev bag. The creator is a Falcon-512 post-quantum vault, verifiable on-chain. No mint or freeze authority." Do not call the token itself quantum-resistant.

## Website

Live at **[qubitsol.io](https://qubitsol.io)**, with the devnet launch of Qubit Test ($QT) at [qubitsol.io/devnet](https://qubitsol.io/devnet). `site/` is the token's homepage, plus `/learn`, an explainer on quantum computing and Falcon keys. It is static (no build step). Fill in `CONFIG` at the top of [`site/app.js`](site/app.js) at launch: ticker, mint, vault, key fingerprint, program ID and links. With a vault set, the homepage reads the vault's SOL balance live from Solana. Deploy it on Vercel with `site` as the root directory.

## Launchpad handoff

Planning to launch a quantum-resistant coin of your own? [LAUNCHPAD-HANDOFF.md](LAUNCHPAD-HANDOFF.md) is a standalone runbook written for third-party launchpads: prerequisites, building and deploying the program from this repository, registering a Falcon-512 vault, launching on Pump.fun with the vault as creator, and day-2 operations. Nothing else in the repository is needed to follow it, and no launchpad-specific credentials appear anywhere in it.

## Repository layout

```
src/
  cli.ts        qrt command-line tool
  vault.ts      vault address, init, deposit, claim and withdraw builders
  pump.ts       Pump.fun create_v2, buy, sweep and collect, encoded from the IDL
  actions.ts    on-chain actions shared by the CLI and the simulation
  keys.ts       Falcon key files: generate, read, check, fingerprint
  token.ts      SPL Token / Token-2022 helpers (TransferChecked, ATA)
  vector.ts     what we use from the Vector SDK
test/           offline tests (no validator needed)
site/           token homepage and /learn (static, deploys to Vercel)
.github/        devnet simulation and Lean proofs workflows
scripts/        set-program-id, build-program, deploy, local-validator, devnet-sim, pump-clone-args
vendor/vector   Blueshift Vector, git submodule pinned to 4b31a5d
```

## Requirements

- Node.js 22+
- For building and deploying the program: Rust, the [Solana / Agave CLI](https://docs.anza.xyz/cli/install) 4.2.2 or later (V1 transactions[^v1]), and `cargo-build-sbf`

## Setup

```bash
git clone --recurse-submodules https://github.com/naps000/Quantum-Resistant-Token
cd Quantum-Resistant-Token
npm install
npm test          # offline: keys, vault address, signature checks
```

Already cloned without submodules? Run `git submodule update --init`.

## Deploy the program

Vector's upstream program ID (`vectorcLB...`) is not deployed, and only Blueshift holds its keypair.[^vector] You deploy your own copy under your own ID.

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

Pump.fun's website always makes the connected wallet the creator, so the launch is built by `qrt launch` instead:

1. Run `qrt keygen` and `qrt init`, so the vault exists before launch.
2. `qrt launch` sends Pump.fun's `create_v2` with `user` = your fee wallet (it signs and pays) and `creator` = the vault address, and no dev buy.[^pumpdocs]
3. On Solscan or Orb, confirm the mint shows mint authority **none** and freeze authority **none**, and `qrt inspect --key falcon.pub --mint <MINT>` prints the coin creator as "this vault".[^pumpfun]
4. Publish `falcon.pub` and the vault address so anyone can verify them.
5. Sweep creator fees into the vault with `qrt collect-fees` whenever you like. Anyone can run it; the fees can only go to the vault.

Rehearse all of it on devnet first: see [Devnet simulation](#devnet-simulation).

## Devnet simulation

[`scripts/devnet-sim.ts`](scripts/devnet-sim.ts) runs the whole launch on Solana devnet and reports every step with explorer links. The [Devnet simulation workflow](.github/workflows/devnet-simulation.yml) runs it in GitHub Actions on every push to the branch, or on demand from the Actions tab.

| Step | What it proves |
| --- | --- |
| 1-2. Falcon keypair, `qrt init` | A Falcon-512 key gets a vault PDA on Vector |
| 3. `qrt launch` | Pump.fun `create_v2` accepts the vault as creator, paid by an ordinary wallet, no dev buy |
| 4. Creator check | `BondingCurve.creator` on-chain equals the vault |
| 5. A separate trader buys | The coin earns creator fees |
| 6. `qrt collect-fees` | Sweep + collect pays the fees into the vault |
| 7. `qrt withdraw-sol` | Only a valid Falcon signature moves SOL out |
| 8. Attack: wrong Falcon key | A signature from any other key is rejected |
| 9. Attack: fee wallet redirects | Changing the recipient after signing is rejected |

The workflow builds Vector, deploys it to devnet if needed and funds itself from the devnet faucet. Faucets rate-limit CI, so add these optional repository secrets (Settings, Secrets and variables, Actions) for reliable runs. Use devnet-only keys:

- `DEVNET_FEE_WALLET`: a Solana CLI keypair JSON with about 5 devnet SOL from [faucet.solana.com](https://faucet.solana.com).
- `DEVNET_PROGRAM_KEYPAIR`: a keypair JSON for the Vector program ID, so the program is deployed once and reused.

When the fee wallet is short of devnet SOL, the workflow falls back to a **local fork of devnet**: a `solana-test-validator` that clones Pump.fun's programs and accounts from devnet ([`scripts/pump-clone-args.ts`](scripts/pump-clone-args.ts)) and loads the freshly built Vector program. The steps are identical, and the job summary says which mode ran. The first full run passed 9/9 in fork mode.

Run it locally the same way: `FEE_WALLET=keys/fee-wallet.json npx tsx scripts/devnet-sim.ts`.

## CLI reference

Flags shared by every command: `--rpc <URL>` (default `$RPC_URL`, else devnet) and `--fee-wallet <path>` (default `$FEE_WALLET`, else `~/.config/solana/id.json`).

```bash
# Generate a Falcon keypair: keys/falcon.key (secret, 0600) + keys/falcon.pub
npm run qrt -- keygen

# Register the vault (the fee wallet pays rent)
npm run qrt -- init --key keys/falcon.pub

# Launch on Pump.fun with the vault as creator (asks you to type "launch")
npm run qrt -- launch --key keys/falcon.pub --coin-name "My Coin" --symbol MYC --uri https://example.com/metadata.json

# Sweep creator fees into the vault (permissionless)
npm run qrt -- collect-fees --key keys/falcon.pub --mint <MINT>

# Move SOL out of the vault with a Falcon signature (asks you to type "withdraw")
npm run qrt -- withdraw-sol --secret keys/falcon.key --to <WALLET> --amount 0.5

# Check the vault: address, fingerprint, nonce, SOL, coin creator
npm run qrt -- inspect --key keys/falcon.pub --mint <MINT>

# Any tokens the vault receives: deposit and Falcon-signed claim
npm run qrt -- deposit --key keys/falcon.pub --mint <MINT> --amount 1000000
npm run qrt -- claim --secret keys/falcon.key --mint <MINT> --to <WALLET> --amount 250000
```

Signed actions expire after `--valid-slots` slots (default 300, about two minutes). If one does not land in time, sign a new one.

## Verify the creator (for anyone)

Holders don't need to trust the deployer. With the published `falcon.pub`:

1. **The creator:** on Pump.fun or Solscan, the coin's creator address is the published vault address.
2. **The address:** `qrt inspect --key falcon.pub` derives the vault from the public key alone. It must match.
3. **The mint:** mint authority and freeze authority read none.
4. **The program:** the Vector program's upgrade authority reads none, so its code cannot change.

`inspect` only ever needs the **public** key. It refuses a secret key file and says so.

## Security notes

- **Unaudited.** Neither this repo nor Vector lists an audit.[^vector] Test everything on devnet first.
- **Lost Falcon key = lost creator earnings.** There is no recovery. Back up `falcon.key` offline.
- **Keep the secret key off networked machines where you can.** Today the CLI signs and sends on one machine. Splitting signing onto an offline device is a planned improvement.
- **Make the program immutable** after testing. While it is upgradeable, the upgrade key controls every vault.
- **Pump.fun's admin can reassign creators.** A full Pump.fun admin compromise could redirect future creator fees, never what is already in the vault. Sweep often.
- **Fees withdrawn to a normal wallet lose protection.** Once SOL lands in an Ed25519 wallet, it is exposed like any other.

## Roadmap

- [x] `qrt launch`: Pump.fun `create_v2` with the vault as creator, paid by the fee wallet
- [x] `qrt collect-fees` and `qrt withdraw-sol`
- [x] Devnet simulation in GitHub Actions
- [x] Green simulation run: 9/9 on a local fork of devnet
- [ ] Green run on devnet itself (add the `DEVNET_FEE_WALLET` secret), then a mainnet launch
- [ ] Offline signing: export an unsigned transaction, sign on an air-gapped device, submit from the fee wallet
- [x] Lean 4 proofs of the Falcon verifier's math rebuilt in CI
- [ ] Audit
- [ ] Follow Solana's native post-quantum signatures, targeted for mainnet by March 2027[^solana-pq]

## Credits

### Naps000: concept and launch

[Naps000](https://github.com/naps000) came up with the project and set its direction: a Pump.fun launch on Solana whose creator is a Falcon-512 vault, with no dev bag, independent of Pump.fun, rehearsed in a public devnet simulation.

The code, docs and site were built with Claude. The post-quantum foundations are the work of the people below.

### Vector, by Blueshift

[blueshift-gg/vector](https://github.com/blueshift-gg/vector) (MIT) is the on-chain program that lets a Falcon-512 key control a Solana PDA. It is vendored here unmodified as a submodule at commit [`4b31a5d`](https://github.com/blueshift-gg/vector/tree/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a). `scripts/set-program-id.sh` changes only its program ID in your local copy.

Contributors (from the repository's git history): [Leonardo Donatacci (L0STE)](https://github.com/L0STE), [Dean Little (deanmlittle)](https://github.com/deanmlittle), [David Leung (dhl)](https://github.com/dhl), [Arthur Bretas (BretasArthur1)](https://github.com/BretasArthur1) and [Rishav Mehra (rishavmehra)](https://github.com/rishavmehra).

The files this repo relies on:

| File in Vector | What it does here |
| --- | --- |
| [`programs/vector/src/schemes/falcon512.rs`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/programs/vector/src/schemes/falcon512.rs) | On-chain Falcon-512 scheme: stores the prepared key, verifies signatures |
| [`programs/vector/src/instructions/initialize.rs`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/programs/vector/src/instructions/initialize.rs) | `qrt init`: creates the vault PDA for a Falcon key |
| [`programs/vector/src/instructions/advance.rs`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/programs/vector/src/instructions/advance.rs) | `qrt claim`: checks the Falcon signature and expiry, moves the nonce |
| [`programs/vector/src/instructions/passthrough.rs`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/programs/vector/src/instructions/passthrough.rs) | `qrt claim`: lets the vault PDA sign the token transfer |
| [`sdk/ts/src/schemes/falcon512.ts`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/sdk/ts/src/schemes/falcon512.ts) | Key generation and claim signing, used by [`src/vector.ts`](src/vector.ts) |
| [`sdk/ts/src/scheme.ts`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/sdk/ts/src/scheme.ts) | Program ID and vault PDA derivation |
| [`sdk/ts/src/digest.ts`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/sdk/ts/src/digest.ts) | What exactly the Falcon key signs |
| [`sdk/ts/src/verify.ts`](https://github.com/blueshift-gg/vector/blob/4b31a5dab4fe52555e84c19fc89f53c31f3a1c5a/sdk/ts/src/verify.ts) | Offline verifier used by [`test/offline.test.ts`](test/offline.test.ts) |

### solana-falcon512, by Blueshift

[blueshift-gg/solana-falcon512](https://github.com/blueshift-gg/solana-falcon512) is the verify-only Falcon-512 implementation that runs on-chain inside Vector ([`src/`](https://github.com/blueshift-gg/solana-falcon512/tree/0ee114f669c08bbaa37a607eb596db0214bd762f/src): `codec.rs`, `ntt.rs`, `lib.rs`, with [`formal_verification/`](https://github.com/blueshift-gg/solana-falcon512/tree/0ee114f669c08bbaa37a607eb596db0214bd762f/formal_verification)). Contributors: [Abishek (abishekk92)](https://github.com/abishekk92), [Dean Little (deanmlittle)](https://github.com/deanmlittle), [0X-SquidSol](https://github.com/0X-SquidSol) and [Leonardo Donatacci (L0STE)](https://github.com/L0STE). It is checked against [PQClean](https://github.com/PQClean/PQClean)'s `falcon-512` reference.[^vector]

Its Lean 4 formal verification was written by [Abishek (abishekk92)](https://github.com/abishekk92), with the end-to-end lazy-bound proof and the move to Mathlib-free proofs by [Dean Little (deanmlittle)](https://github.com/deanmlittle). See [Formal verification](#formal-verification-lean-4).

### noble-post-quantum, by Paul Miller

[paulmillr/noble-post-quantum](https://github.com/paulmillr/noble-post-quantum) generates Falcon-512 keys and signs claims off-chain ([`src/falcon.ts`](https://github.com/paulmillr/noble-post-quantum/blob/48e493397e69fa3e377bd454ff5261b1a7e22651/src/falcon.ts)). Main author: [Paul Miller (paulmillr)](https://github.com/paulmillr), with Leon Acosta among other contributors.

### Pump.fun public docs

[pump-fun/pump-public-docs](https://github.com/pump-fun/pump-public-docs) documents the instructions referenced here: [`docs/instructions/COIN_CREATION.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/instructions/COIN_CREATION.md) (`create_v2` accounts and the `creator` argument), [`docs/CPI_README.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/CPI_README.md) (calling Pump.fun from another program) and [`idl/pump.json`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl/pump.json).

### Research

- The [Lean 4](https://lean-lang.org/) theorem prover and its community, for the tooling behind the verifier's proofs.
- [Solana Foundation](https://solana.com/news/solana-is-going-post-quantum), [Anza](https://github.com/anza-xyz) and [Firedancer (Jump Crypto)](https://github.com/firedancer-io/firedancer) for Solana's post-quantum roadmap and the choice of Falcon.[^solana-readiness][^jump]
- The Falcon team for the [Falcon specification](https://falcon-sign.info/).[^falcon]

## License

This repository has no license yet; add one before accepting contributions. Vector, solana-falcon512 and noble-post-quantum keep their own licenses.

## References

[^vector]: Blueshift, [Vector](https://github.com/blueshift-gg/vector): Solana accounts controlled by Ed25519, secp256k1, Falcon-512, ML-DSA-44, Winternitz or XMSS keys. Pinned commit `4b31a5d`.
[^falcon512-crate]: Blueshift, [solana-falcon512](https://github.com/blueshift-gg/solana-falcon512): the on-chain Falcon-512 verifier Vector uses.
[^falcon512-lean]: Blueshift, [solana-falcon512 `formal_verification/Falcon512.lean`](https://github.com/blueshift-gg/solana-falcon512/blob/0ee114f669c08bbaa37a607eb596db0214bd762f/formal_verification/Falcon512.lean): scope of the Lean proofs and what is left to tests.
[^nist]: NIST, [Post-Quantum Cryptography project](https://csrc.nist.gov/projects/post-quantum-cryptography): Falcon was selected for standardization as FN-DSA.
[^falcon]: [Falcon: Fast-Fourier Lattice-based Compact Signatures over NTRU](https://falcon-sign.info/), specification and reference implementation.
[^shor]: P. W. Shor, [Polynomial-Time Algorithms for Prime Factorization and Discrete Logarithms on a Quantum Computer](https://arxiv.org/abs/quant-ph/9508027), SIAM J. Computing, 1997.
[^ed25519]: Solana, [Accounts](https://solana.com/docs/core/accounts): account addresses are Ed25519 public keys or program derived addresses.
[^solana-pq]: Solana Foundation, [Solana Is Going Post-Quantum](https://solana.com/news/solana-is-going-post-quantum), December 3, 2026.
[^solana-readiness]: Solana Foundation, [Solana's Quantum Readiness](https://solana.com/news/quantum-readiness), April 27, 2026.
[^jump]: Jump Crypto, [Quantum Migration Paths for Solana](https://jumpcrypto.com/resources/quantum-migration-paths-for-solana), April 27, 2026.
[^v1]: Solana, [Larger transaction sizes (V1 transactions, SIMD-0385)](https://solana.com/upgrades/larger-transaction-sizes).
[^pumpdocs]: Pump.fun, [pump-public-docs](https://github.com/pump-fun/pump-public-docs): [`COIN_CREATION.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/instructions/COIN_CREATION.md) (`create_v2`: `user` is the signer and payer, `creator` is an address argument), [`CPI_README.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/CPI_README.md), and [`PUMP_PROGRAM_README.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/PUMP_PROGRAM_README.md) (program `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` on mainnet and devnet).
[^pumpfun]: Helius, [Explore token authorities](https://www.helius.dev/docs/orb/explore-authorities): Pump.fun sets mint authority to null; BloFin Academy, [How coins are created on Pump.fun](https://blofin.com/academy/education/pumpfun/how-coins-are-created-on-pump-fun): live Pump.fun coins have mint and freeze authority set to none.
