# Devnet Launch Report — "Qubit Test" ($QT)

> Status: **LAUNCHED SUCCESSFULLY on Solana devnet** (2026-12-06, slot ~530 million).
> Read this top to bottom — every address, transaction id, and command you need is here.

## 1. What happened

`qrt` launched a real Pump.fun coin on **devnet** whose **coin creator is a
Falcon-512 vault** (a post-quantum signature scheme), not a normal ed25519
wallet. The fee wallet only pays gas. The vault PDA is parked into the Pump.fun
`create_v2` `creator` field, so **all creator fees can only ever flow back into
the vault**, and moving value out of the vault requires an on-chain-verified
Falcon-512 signature every time.

Flow of the launch, in order:

1. `qrt init` — created and initialized the vault PDA on the Vector program.
2. `qrt launch --coin-name "Qubit Test" --symbol QT` — called the **real
   Pump.fun program** `create_v2`. It minted the Token-2022 coin, created the
   bonding curve, and registered the **vault PDA as the coin's creator**.
   No dev buy, no mayhem, standard fee schedule.

## 2. Canonical addresses (devnet)

| Thing | Address |
|---|---|
| Coin name / ticker | Qubit Test / $QT |
| Mint (Token-2022) | `GqSKRAViGeQRKsbWp9E3oP537pps6Jm3wG7wsEQQyH7o` |
| Falcon vault PDA (coin creator) | `ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC` |
| Vector program (vault infra) | `EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m` |
| Pump.fun program | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` |
| Fee wallet (payer, normal ed25519) | `G3aWJsdtrRT12HnC9R2BVoyErQbtGXseaM9c2xt1MJUJ` |

## 3. Transactions

| Step | Tx |
|---|---|
| Vault init | `2f3YNPqJm5ZRxA7M9B2ypVn32YTCrYnnvt9dmF9oHkijBNkv2YLVX4GCoaiGBvcTG3nqZq7Am3TVYzW1rbAWrzNe` |
| Coin launch | `4NEadJttdG2eadTghhFES7DJp3QKtSANZU3y4mXeYwmgPUmw9epfzHgQwqabXa7EzpvoatciFN3ETCdQrPGtq3Ct` |
| Metadata uri | `https://github.com/naps000/Quantum-Resistant-Token` |

Explorer: prefix any address/tx with `https://explorer.solana.com/address/` or
`/tx/` (add `?cluster=devnet`).

## 4. Balances at time of writing

| Account | SOL |
|---|---|
| Fee wallet `G3aW…MJUJ` | 4.01071143 |
| Vault `ymzEy…viC` | 0.0031621 (own rent; vault holds 0 $QT — no dev buy) |

## 5. How the vault works (the core design)

- The vault is a PDA under the **Vector** program:
  `["vector", scheme=4 (Falcon-512), sha256(falcon_pubkey)]`.
  Its account is a 76-byte header (nonce, seed, created slot, scheme, bumps)
  followed by the **897-byte Falcon public key**.
- Nobody — including the fee wallet — can move tokens/SOL out of it with a
  normal Solana signature. Spending is a two-instruction pair:

  1. **Advance** — submits the entire transaction signed **off-chain with the
     Falcon-512 key**. The program verifies that lattice signature on-chain
     (this is the post-quantum resistance), checks `valid_until` expiry, and
     rotates a 32-byte hash-chain nonce (replay-proof key rotation supported
     inside the same transaction via `next_key`).
  2. **Passthrough** — executes the inner transfer/withdraw **as the vault**.

- The fee wallet that pays for the transaction cannot change recipient,
  amount, or expiry: the Falcon signature covers the whole message including
  the payer and `valid_until`.
- Deposits into the vault require **no** Falcon signature (anyone can top it
  up). Every outbound move requires a fresh signature; same-slot reuse of a
  nonce is refused; using the vector's own nonce cancels all pending
  nonce-account signatures.

**Why it matters:** a large quantum computer will one day break
ed25519/SECP256k1 (the schemes behind normal Solana wallets). Lattice
signatures (Falcon-512) survive that. A $QT holder's funds stay claimable
with the Falcon key alone — no migration needed.

## 6. Fee flow (where the money goes)

Real Pump.fun trading, with `creator = <vault PDA>`:

```
buyers trade on the bonding curve
        │  creator-fee share accrues
        ▼
pump creator-vault PDA  ["creator-vault", <vault PDA>]
        │  qrt collect-fees   (permissionless, fixed destination)
        ▼
Falcon vault PDA `ymzEy…viC`
        │  qrt withdraw-sol / claim   (Falcon-512 signature required)
        ▼
recipient of your choice
```

Key point: `collect_creator_fee_v2` sends **only to the coin's creator** —
which **is** the vault. So fees are physically incapable of going anywhere
else; only the Falcon key can move them further.

## 7. CLI commands (this repo, devnet)

```bash
# status
npx tsx src/cli.ts inspect --key keys/falcon.pub \
  --mint GqSKRAViGeQRKsbWp9E3oP537pps6Jm3wG7wsEQQyH7o \
  --fee-wallet C:/Users/napol/.config/solana/evo-deployer.json

# sweep creator fees into the vault
npx tsx src/cli.ts collect-fees --key keys/falcon.pub \
  --fee-wallet C:/Users/napol/.config/solana/evo-deployer.json

# move SOL out of the vault (Falcon sig; NOT needed for fees still on curve)
npx tsx src/cli.ts withdraw-sol --secret keys/falcon.key \
  --to <DEST_WALLET> --amount 0.5 \
  --fee-wallet C:/Users/napol/.config/solana/evo-deployer.json

# claim tokens out of the vault
npx tsx src/cli.ts claim --secret keys/falcon.key \
  --mint GqSKRAViGeQRKsbWp9E3oP537pps6Jm3wG7wsEQQyH7o \
  --to <DEST_WALLET> --amount 1000000 \
  --fee-wallet C:/Users/napol/.config/solana/evo-deployer.json

# deposit tokens into the vault (no Falcon sig needed)
npx tsx src/cli.ts deposit --key keys/falcon.pub --mint <MINT> --amount 1000000
```

Common flags: `--rpc <URL>` (default devnet), `--fee-wallet <PATH>`
(payer keypair JSON), `--valid-slots 300` (expiry of an off-chain Falcon sig).

## 8. Local key files — DO NOT DELETE

- `keys/falcon.pub` — Falcon-512 public key. Defines the vault address.
- `keys/falcon.key` — Falcon-512 **secret key**. The only way to ever move
  tokens/SOL out of the vault. Keep private, back it up.
- `~/.config/solana/evo-deployer.json` — devnet fee wallet
  (`G3aW…MJUJ`, 4.01 SOL).

Losing `keys/falcon.key` = vault and all future creator fees are lost
forever. There is no recovery: that is the point of a signature-scheme vault.

## 9. Mint authority — renounced at creation (on-chain proof)

The Qubit Test mint (`GqSKRAViGeQRKsbWp9E3oP537pps6Jm3wG7wsEQQyH7o`,
Token-2022) was decoded directly from devnet RPC
(`getAccountInfo` base64 → spl-token-2022 `unpackMint`):

| Field | Value | Meaning |
|---|---|---|
| `mint_authority` | **None** | No account can mint — ever. Pump.fun's `create_v2` set this in the create tx itself. |
| `freeze_authority` | **None** | No one can freeze token accounts. |
| `supply` | 1,000,000,000,000 (decimals 6) = **1,000,000,000 QT** | The entire max supply, minted once at creation. Fixed. |
| Program | `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` (Token-2022) | — |

There is no `SetAuthority` revoke transaction to perform: renunciation was
**baked into the launch transaction**
`4NEadJttdG2eadTghhFES7DJp3QKtSANZU3y4mXeYwmgPUmw9epfzHgQwqabXa7EzpvoatciFN3ETCdQrPGtq3Ct`.
Supply cannot grow: minting requires a mint authority, and it is `None`.

Proof reproduction:

```bash
curl https://api.devnet.solana.com -X POST -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["GqSKRAViGeQRKsbWp9E3oP537pps6Jm3wG7wsEQQyH7o",{"encoding":"base64"}]}'
# decode data[0] with @solana/spl-token unpackMint(TOKEN_2022_PROGRAM_ID):
#   mintAuthority: null, freezeAuthority: null, supply: 1000000000000n
```

Same holds for any future mainnet launch using this codebase: the mint
authority is `None` from the moment the coin is created — a permanent
quantum-safe cap on token issuance.

## 10. Devnet vs mainnet

| | devnet (this launch) | mainnet (future) |
|---|---|---|
| Vault program | `EuyAVcz…oz8m` | same program, sbpfv3-clean ELF already deployed via `Aw4m` toolchain |
| Cost so far | ~0.011 SOL of devnet gas | real funds; same commands |
| Risk | none — play money | run a smoke test on `devnet` first, use a fresh fee wallet |

## 11. Implementation pointers (for code readers)

- `src/pump.ts` — hand-encoded Pump.fun `create_v2`, `buy_exact_quote_in_v3`,
  `sweep_creator_fee`, `collect_creator_fee_v2` tx builders; PDAs
  (`["bonding-curve", mint]`, `["creator-vault", creator]`), constants.
- `src/vault.ts` — vault address derivation, deposit (no sig), claim,
  `withdraw-sol`, inspect.
- `src/actions.ts` — wires txs: fee wallet pays, Falcon key signs off-chain.
- `vendor/vector/programs/vector/src/instructions/advance.rs` — the on-chain
  Falcon-512 verification + nonce-rotation logic (the heart of the project).
