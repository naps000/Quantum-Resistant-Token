# Quantum Resistant Token

A Falcon-512 post-quantum vault for a token deployer's allocation on Solana, built on Blueshift's [Vector](https://github.com/blueshift-gg/vector) program.[^vector]

## TL;DR

- **The idea:** the deployer (dev) locks their own token allocation in a vault that only a **Falcon-512** signature can open. Falcon-512 is a NIST post-quantum signature scheme.[^nist][^falcon]
- **Why it matters to holders:** a dev wallet is usually the biggest single bag. If a future quantum computer cracks it, the attacker can dump that bag on everyone. A Falcon vault takes that risk off the table, and **anyone can verify it on-chain**.
- **Who is protected:** the **deployer's tokens inside the vault**. Holders' own wallets are normal Solana wallets and are **not** made quantum-resistant by this repo.
- **How fees work:** the deployer's normal wallet (Phantom, Solana CLI) pays every fee. It cannot move vault tokens, because the Falcon signature covers the whole transaction.
- **What's in the repo:** the `qrt` CLI (`keygen`, `inspect`, `init`, `deposit`, `claim`), scripts to build and deploy Vector under your own program ID, and offline tests.
- **Status:** experimental and **unaudited**. Vector's own README says the program is undeployed.[^vector] Use devnet and small amounts only.

## Why a normal wallet is at risk (plain English)

Every Solana wallet is a lock and key. Your **address is your public key**, so everyone can see your lock. Solana keys use Ed25519, an elliptic-curve scheme.[^ed25519] Today, nobody can rebuild a private key from a public key. A large enough quantum computer running **Shor's algorithm** could.[^shor][^solana-pq]

Falcon-512 is a different kind of lock. It is built on lattice math, and no quantum algorithm is known that rebuilds its private key from its public key.[^nist][^falcon] Solana's two main validator client teams, Anza and Firedancer, both picked Falcon for Solana's own upgrade.[^solana-readiness][^jump]

```mermaid
flowchart LR
    subgraph today["Normal wallet: Ed25519"]
        A["Address = public key<br/>visible to everyone"] --> B["Quantum computer<br/>runs Shor's algorithm"]
        B --> C["Rebuilds the private key"]
        C --> D["Drains the wallet"]
    end
    subgraph vault["Falcon-512 vault"]
        E["Vault address = a PDA<br/>it has no private key at all"] --> F["Only a Falcon-512 signature<br/>can move its tokens"]
        F --> G["No known quantum attack<br/>on lattice signatures"]
        G --> H["Tokens stay put"]
    end
```

The vault address is a **PDA** (program derived address). A PDA has no private key, so there is nothing for a quantum computer to crack. Jump Crypto calls PDAs inherently quantum safe for this reason.[^jump] The Vector program controls the PDA, and it only obeys a valid Falcon-512 signature.[^vector]

## Why the deployer's bag is the one to protect

```mermaid
flowchart TD
    Q["Quantum computer arrives"]
    Q --> N["Dev bag in a normal wallet"]
    Q --> F["Dev bag in a Falcon vault"]
    N --> N1["Attacker rebuilds the dev's private key"]
    N1 --> N2["Attacker dumps the dev bag"]
    N2 --> N3["Price crashes for every holder"]
    F --> F1["Nothing to crack:<br/>the vault is a PDA, the lock is Falcon-512"]
    F1 --> F2["Dev bag cannot be stolen or dumped by an attacker"]
    F2 --> F3["Holders are spared the biggest single dump risk"]
```

This is a commitment the deployer makes, not a feature of the token. Holders' own wallets stay exposed exactly as they are today. Solana plans native post-quantum signatures for everyone, targeted for mainnet by March 2027.[^solana-pq]

## Independent of Pump.fun

The vault does not run on Pump.fun. It is a PDA of the Vector program and opens only for a Falcon-512 signature, so a compromise of Pump.fun's programs, keys or servers gives an attacker no way into it.

```mermaid
flowchart LR
    H["Attacker takes over Pump.fun"] --> C["Bonding curve and pools:<br/>reachable, price and liquidity hurt"]
    H -.->|"no path"| V["Dev vault:<br/>Vector PDA, Falcon-512 only"]
    H -.->|"no path"| M["Mint:<br/>mint authority is none"]
```

This protects the deployer's bag, not the market. A Pump.fun breach would still affect liquidity and price for every holder.

## From the deployer's wallet to Pump.fun: the whole flow

```mermaid
flowchart TD
    W["1. Traditional wallet<br/>Phantom or Solana CLI, Ed25519<br/>pays every fee"]
    K["2. Falcon-512 keypair<br/>qrt keygen, made on the deployer's device<br/>falcon.key stays secret, falcon.pub is published"]
    P["3. PDA vault<br/>address from seeds: vector, 4, sha256 of falcon.pub<br/>qrt init registers it with Vector"]
    L["4. Launch on Pump.fun<br/>from the traditional wallet, with a dev buy<br/>mint and freeze authority: none"]
    D["5. Move the dev bag into the vault<br/>qrt deposit"]
    V["6. Anyone verifies<br/>qrt inspect with the published falcon.pub"]

    W -->|"generate"| K
    K -->|"derive + register"| P
    W -->|"create coin + dev buy"| L
    L -->|"dev tokens"| D
    P -->|"owns the token account"| D
    D --> V
```

| Step | What you run | What happens | Quantum-resistant? |
| --- | --- | --- | --- |
| 1. Traditional wallet | Phantom or `solana-keygen new` | The deployer's fee wallet | No; keep only SOL for fees in it |
| 2. Falcon keypair | `qrt keygen` | 897-byte public key, 1,281-byte secret key | Yes |
| 3. PDA vault | `qrt init --key keys/falcon.pub` | Vector stores the Falcon public key; the PDA becomes the vault | Yes, a PDA has no private key |
| 4. Pump.fun launch | Pump.fun website | Creates the mint; Pump.fun sets mint and freeze authority to none[^pumpfun] | The mint, yes; the bonding curve, no |
| 5. Deposit the dev bag | `qrt deposit --key ... --mint ... --amount ...` | Dev tokens move into the vault | Yes, from here on |
| 6. Publish and verify | Share `falcon.pub` and the vault address | Anyone can derive and check the vault | Not applicable |

Between steps 4 and 5 the dev tokens sit briefly in the normal wallet. Deposit them right after launch.

## How a claim works

The deployer can still move tokens out later, for example to fund liquidity or a treasury. Every claim is public on-chain.

```mermaid
sequenceDiagram
    autonumber
    participant H as Deployer's device<br/>Falcon secret key
    participant W as Traditional wallet<br/>pays fees
    participant V as Vector program
    participant T as Token program
    W->>H: Vault nonce + claim details<br/>recipient, amount, expiry
    H->>H: Sign the transaction digest with Falcon-512
    H->>W: Falcon signature, 666 bytes
    W->>V: Send the transaction, fee paid by the wallet
    V->>V: Verify the Falcon signature<br/>check expiry, move the nonce
    V->>T: Passthrough, the vault PDA signs TransferChecked
    T-->>W: Tokens arrive at the recipient
    Note over W,V: Changing the recipient or amount breaks the signature.<br/>Resending an old claim fails because the nonce moved.
```

The technical details:

1. A Falcon-512 public key (897 bytes) is registered with Vector. Its vault is the PDA `["vector", 4, sha256(pubkey)]`, where `4` is Falcon-512's scheme byte.[^vector]
2. The vault PDA owns an ordinary associated token account for the mint. Anyone can deposit into it.
3. To claim, the deployer signs `"vector:" || digest` with the Falcon key. The digest covers every instruction, the fee payer, the vault's nonce and an expiry slot.[^vector]
4. The fee wallet submits `[create recipient token account, Advance, Passthrough(TransferChecked)]` as a V1 transaction.[^v1] Vector checks the signature with Blueshift's `solana-falcon512` verifier (about 170K compute units), moves the nonce so the claim cannot be replayed, and signs the transfer as the vault.[^vector][^falcon512-crate]

## What is and is not protected

```mermaid
flowchart LR
    subgraph safe["Quantum-resistant"]
        S1["Deployer's tokens inside the Falcon vault"]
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
| Deployer's tokens inside the vault | Falcon-512 | Yes |
| Deployer's fee wallet | Ed25519 | No, but it should hold only SOL for fees |
| Mint with mint and freeze authority revoked | None | Yes, there is no key |
| Holders' wallets | Ed25519 | No |
| Vector program while upgradeable | Upgrade authority (Ed25519) | No: make it immutable (see Deploy) |

**Solana closes the rest of the gap.** The Solana Foundation is targeting mainnet for native post-quantum signatures by March 2027; they have run on a test cluster since October 2026.[^solana-pq] That upgrade brings the same kind of protection to everything in the exposed list, holders' wallets included, and lets programs such as Pump.fun move their keys over. The dev vault gets there first.

**Honest wording for launch posts:** "The dev allocation is locked in a Falcon-512 post-quantum vault, verifiable on-chain. No mint or freeze authority." Do not call the token itself quantum-resistant.

## Website

`site/` is the token's homepage: a static page (no build step) that explains the vault and lists the values anyone can verify. Fill in `CONFIG` at the top of [`site/app.js`](site/app.js) at launch: ticker, mint, vault, key fingerprint, program ID and links. With a mint and vault set, the page reads the vault's balance live from Solana. Deploy it on Vercel with `site` as the root directory.

## Repository layout

```
src/
  cli.ts        qrt command-line tool
  vault.ts      vault address, init, deposit and claim builders
  keys.ts       Falcon key files: generate, read, check, fingerprint
  token.ts      SPL Token / Token-2022 helpers (TransferChecked, ATA)
  vector.ts     what we use from the Vector SDK
test/           offline tests (no validator needed)
site/           token homepage (static, deploys to Vercel)
scripts/        set-program-id, build-program, deploy, local-validator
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
npm test          # offline: keys, vault address, claim signature checks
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

1. Run `qrt keygen` and `qrt init` first, so the vault exists before launch.
2. Create the coin on Pump.fun from the deployer's normal wallet, with a dev buy if you want one.
3. On Solscan or Orb, confirm the mint shows mint authority **none** and freeze authority **none**. Pump.fun sets both.[^pumpfun]
4. Deposit the dev tokens into the vault right away with `qrt deposit`. Token and Token-2022 mints both work. Token-2022 mints with a transfer hook are not supported yet.
5. Publish `falcon.pub` and the vault address so anyone can verify them.

## Next: put the deployer inside the vault (planned)

The flow above still launches from a normal wallet, so the dev buy sits in an Ed25519 wallet for a moment before the deposit. Pump.fun's `create_v2` separates the account that pays (`user`, a signer) from the coin's `creator`, which is just an address argument. Pump.fun also documents calling its program from another program (CPI).[^pumpdocs] Vector gives every vault a second address, its **system PDA**, which holds SOL and can sign through a Falcon-authorized Passthrough.[^vector]

Together, these let the vault itself be the deployer:

```mermaid
flowchart TD
    F["Traditional wallet<br/>pays only the network fee"]
    S["Falcon-512 signature<br/>covers the whole transaction"]
    subgraph tx["One V1 transaction"]
        A["Vector Advance<br/>verifies the Falcon signature"]
        P["Vector Passthrough<br/>signs as the vault's system PDA"]
        C["Pump.fun create_v2<br/>user = creator = vault system PDA"]
        B["Pump.fun buy_v2<br/>dev buy lands in a token account the vault owns"]
    end
    F --> A
    S --> A
    A --> P
    P --> C
    P --> B
    C --> R["Creator = a PDA with no private key<br/>creator fees are claimable only with Falcon"]
    B --> R2["Dev bag is never in an Ed25519 wallet"]
```

What this would change:

- **Creator identity:** the coin's on-chain creator is the vault's system PDA, not an Ed25519 wallet.
- **Dev buy:** goes straight into an account only the Falcon key controls.
- **Creator fees:** Pump.fun pays them to a creator vault derived from the creator address, so collecting them should also need the Falcon signature. This needs confirming on devnet.

Open questions before building it: the transaction must fit in 4,096 bytes and 1.4M compute units with Falcon verification (about 170K) plus `create_v2` and `buy_v2`, and Pump.fun must accept a PDA as `user` through CPI. Pump.fun runs the same program on devnet, so this can be tested there first.[^pumpdocs]

## CLI reference

Flags shared by every command: `--rpc <URL>` (default `$RPC_URL`, else devnet) and `--fee-wallet <path>` (default `$FEE_WALLET`, else `~/.config/solana/id.json`).

```bash
# Generate a Falcon keypair: keys/falcon.key (secret, 0600) + keys/falcon.pub
npm run qrt -- keygen

# Register the vault (the fee wallet pays rent)
npm run qrt -- init --key keys/falcon.pub

# Deposit tokens from the fee wallet's token account
npm run qrt -- deposit --key keys/falcon.pub --mint <MINT> --amount 1000000

# Check a vault: address, fingerprint, nonce, balance
npm run qrt -- inspect --key keys/falcon.pub --mint <MINT>

# Claim to any wallet (asks you to type "claim"; --yes skips the prompt)
npm run qrt -- claim --secret keys/falcon.key --mint <MINT> --to <WALLET> --amount 250000
```

A claim expires after `--valid-slots` slots (default 300, about two minutes). If it does not land in time, sign a new one.

## Verify the deployer's vault (for anyone)

Holders don't need to trust the deployer. With the published `falcon.pub`:

1. **The program:** on an explorer, the Vector program's upgrade authority shows **none**, so its code cannot change.
2. **The address:** `qrt inspect --key falcon.pub --mint <MINT>` derives the vault from the public key alone. It must match the published vault address.
3. **The owner:** the dev tokens sit in a token account whose owner is that vault address, not a normal wallet.
4. **The history:** every claim out of the vault is a public transaction on the vault address.

`inspect` only ever needs the **public** key. It refuses a secret key file and says so.

## Security notes

- **Unaudited.** Neither this repo nor Vector lists an audit.[^vector] Do not hold meaningful value until both are audited.
- **Lost Falcon key = lost tokens.** There is no recovery. Back up `falcon.key` offline.
- **Keep the secret key off networked machines where you can.** Today `claim` signs and sends on one machine. Splitting signing onto an offline device is a planned improvement.
- **Make the program immutable** after testing. While it is upgradeable, the upgrade key can drain every vault.
- **Claimed tokens lose protection.** Once in a normal wallet, they are back under Ed25519.

## Roadmap

- [ ] Deploy and test end to end on devnet
- [ ] `qrt launch`: create the Pump.fun coin and dev buy from the vault's system PDA (see "Next: put the deployer inside the vault")
- [ ] Offline signing: export an unsigned claim, sign on an air-gapped device, submit from the fee wallet
- [ ] "Verify the vault" web page (public key in, address and balance out)
- [ ] Audit
- [ ] Follow Solana's native post-quantum signatures, targeted for mainnet by March 2027[^solana-pq]

## Credits

This repository is a thin layer on other people's work. The post-quantum parts are theirs.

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

### noble-post-quantum, by Paul Miller

[paulmillr/noble-post-quantum](https://github.com/paulmillr/noble-post-quantum) generates Falcon-512 keys and signs claims off-chain ([`src/falcon.ts`](https://github.com/paulmillr/noble-post-quantum/blob/48e493397e69fa3e377bd454ff5261b1a7e22651/src/falcon.ts)). Main author: [Paul Miller (paulmillr)](https://github.com/paulmillr), with Leon Acosta among other contributors.

### Pump.fun public docs

[pump-fun/pump-public-docs](https://github.com/pump-fun/pump-public-docs) documents the instructions referenced here: [`docs/instructions/COIN_CREATION.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/instructions/COIN_CREATION.md) (`create_v2` accounts and the `creator` argument), [`docs/CPI_README.md`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/CPI_README.md) (calling Pump.fun from another program) and [`idl/pump.json`](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl/pump.json).

### Research

- [Solana Foundation](https://solana.com/news/solana-is-going-post-quantum), [Anza](https://github.com/anza-xyz) and [Firedancer (Jump Crypto)](https://github.com/firedancer-io/firedancer) for Solana's post-quantum roadmap and the choice of Falcon.[^solana-readiness][^jump]
- The Falcon team for the [Falcon specification](https://falcon-sign.info/).[^falcon]

## License

This repository has no license yet; add one before accepting contributions. Vector, solana-falcon512 and noble-post-quantum keep their own licenses.

## References

[^vector]: Blueshift, [Vector](https://github.com/blueshift-gg/vector): Solana accounts controlled by Ed25519, secp256k1, Falcon-512, ML-DSA-44, Winternitz or XMSS keys. Pinned commit `4b31a5d`.
[^falcon512-crate]: Blueshift, [solana-falcon512](https://github.com/blueshift-gg/solana-falcon512): the on-chain Falcon-512 verifier Vector uses.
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
