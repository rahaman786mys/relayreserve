# RelayReserve

A release-deadline prediction market on Solana that turns a pledged NO position into a recovery bounty.

**Live replay:** <https://rahaman786mys.github.io/relayreserve/> · **Source:** <https://github.com/rahaman786mys/relayreserve> · ![CI](https://github.com/rahaman786mys/relayreserve/actions/workflows/ci.yml/badge.svg)

A team trading on "will this release ship on time?" gets more than a forecast. If the release misses, the money behind the NO position becomes a budget for the backup maintainer who picks it up. The rules are enforced by an on-chain program, and the demo replay shows every confirmed transaction.

## 60-second tour

1. Open the [live replay](https://rahaman786mys.github.io/relayreserve/). It starts on the last verified transaction of the missed-deadline run: the backup has been paid.
2. Step with the arrow keys or press **Play**. Each step shows the transaction, its signer, the reserve balance and the confirmed signature. Every step is linked, for example `#recovery/redeem`.
3. Switch the fork at the top to **Shipped on time** to replay the other outcome: the NO position redeems for zero and the creator fees return to the sponsor.
4. Expand **Market terms and evidence** for addresses, deadlines, the validator and the program binary hash. The evidence JSON is linked next to the section heading.
5. The chips under the replay are attempts the program rejected during the run: `WrongWindow`, `WrongSigner`, `RecoveryPending` and `WrongAccount`.

## How it works

1. **Open.** A sponsor names a primary maintainer, a reviewer and a backup maintainer, then sets the trading close, primary deadline and recovery deadline. The program creates a binary pm-AMM market and keeps its settlement authority in a program-derived account.
2. **Trade and pledge.** Anyone trades against the pm-AMM curve. The sponsor buys NO shares and pledges them to the reserve. Pledged shares are no longer in the sponsor's custody.
3. **Attest.** Between trading close and the primary deadline, the primary maintainer and the reviewer co-sign a nonzero release digest. The receipt records Solana time. No receipt by the deadline settles the market to NO.
4. **Settle and redeem.** Anyone can resolve the linked pm-AMM market from the stored receipt. On a miss, the pledged NO shares redeem for one mUSDC per share into the reserve. Swap fees earned by the reserve also stay there.
5. **Pay the fallback.** After a miss, the backup maintainer and the same reviewer co-sign a recovery digest inside the recovery window. Only then can anyone route the reserve to the backup's token account. Without that receipt, the reserve returns to the sponsor once the recovery deadline passes. If the primary shipped, the reserve's creator fees go back to the sponsor.

The reviewer is trusted to check the work behind a digest and can refuse to approve it. The chain verifies signatures, timing and transfers. It does not establish real-world identity, service quality or actual third-party demand.

## Why pm-AMM

- **Built for binary outcomes.** One YES/NO market, priced from its own reserves, with no external price feed or oracle. A release either ships by the deadline or it does not.
- **A counterparty always exists.** The sponsor has to acquire and hold NO shares. On an order book that needs a resting seller; the AMM quotes both sides continuously.
- **Time matters.** pm-AMM liquidity scales with `L_eff = L_0 · sqrt(T − t)`, so the curve tightens as the deadline approaches, exactly when the forecast is most useful.
- **The reserve can hold and redeem outcome tokens.** LPs receive claimable YES+NO pairs and can redeem them 1:1 for collateral. RelayReserve's authority is just another on-chain holder, so pledging, redeeming and routing all use ordinary token accounts.
- **We did not reimplement it.** RelayReserve CPIs into the deployed pm-AMM program for market creation, resolution and redemption, and uses the SDK for quotes and swaps. The pricing curve is the sponsor's, not ours.

## Demo

![RelayReserve replay board](docs/replay.png)

- **Replay (no wallet):** the Vite board in `src/` reads `public/rehearsal.json` and presents the confirmed transactions of both outcomes, with the reserve balance moving step by step.
- **Video:** a [screen recording of the replay board](https://github.com/rahaman786mys/relayreserve/releases/tag/demo-replay) stepping through both outcomes, and an [animated presentation](https://github.com/rahaman786mys/relayreserve/releases/tag/presentation) of the idea and the evidence.
- **Evidence:** `public/rehearsal.json` is generated only after every assertion in `scripts/rehearse.cjs` passes. It records both runs, the signatures, slots, block times, release artifacts and digests, signer roles, odds before and after the trade, the exact amounts, and every rejected attempt with its program error.
- **Cluster:** both runs were executed on a local Surfpool fork of Solana devnet against the real deployed pm-AMM program and mock USDC mint. Nothing here touches mainnet or real funds.

## Repository layout

| Path | Contents |
|---|---|
| `program/` | The RelayReserve SBF program: `open`, `record primary`, `resolve`, `redeem reserve`, `record recovery`, `route reserve` |
| `client/relay.cjs` | Address derivation, instruction builders, pm-AMM SDK helpers, account readers |
| `scripts/rehearse.cjs` | End-to-end rehearsal with assertions for both outcomes |
| `src/` | React replay board |
| `public/rehearsal.json` | Verified transaction evidence |
| `docs/ARCHITECTURE.md` | Accounts, instructions, invariants and trust model |
| `docs/superpowers/` | Design spec and implementation plan |
| `.github/workflows/ci.yml` | Program tests and web build on every push |

## Reproduce

Prerequisites:

- Node 20.19 or newer
- Rust with Agave 2.3.13 (`cargo build-sbf` from the Agave release)
- Surfpool 1.9.0 with access to Solana devnet (the fork fetches pm-AMM and mUSDC from devnet on demand)

Build and test the program:

```bash
cd program
cargo build-sbf
cargo test
```

`Cargo.lock` is committed. It pins a few transitive crates to versions that still build with the SBF platform-tools Rust toolchain; keep `--locked` builds.

Start an isolated validator, then run the rehearsal:

```bash
surfpool start --network devnet --port 18999 --ws-port 19000 --no-studio --no-tui
```

```bash
npm install
npm run rehearse
npm run build
```

The rehearsal deploys the program under a fresh keypair, funds local-only test wallets, advances only the isolated validator's clock, and asserts:

- a receipt outside its window is rejected;
- the wrong signer is rejected;
- the reserve cannot pay either destination while a recovery is pending without an approved receipt;
- the backup, and only the backup, receives the bounty after approval;
- redemption and routing are exact and repeat-safe.

Environment overrides: `RELAY_RPC` (default `http://127.0.0.1:18999`) and `RELAY_BINARY` (default `program/target/deploy/relay_reserve.so`).

Each rehearsal deploys the program under a fresh keypair, so program addresses and signatures differ between runs. `public/rehearsal.json` records the exact run the replay board displays.

## What comes next

- Deploy the program to devnet and open the first public release market.
- Sponsor tooling: a form that builds the `open` transaction, plus a receipt viewer keyed by release digest.
- More reserve backers: several NO holders pledging into one reserve, each with their own receipt.
- A dispute window or multiple reviewers before a recovery receipt unlocks the bounty.

## Attribution

Built for the Solana Perps and Prediction Markets hackathon (December 2026).

- **New for this event:** the RelayReserve program, the receipt and payout rules, the Node client and rehearsal, and the replay board.
- **Third-party infrastructure:** [pm-AMM](https://github.com/solana-foundation/pm-amm) by Spark, an open prediction-market engine on Solana (MIT). This project uses the deployed devnet program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` and the `@pm-amm/sdk` package without modifying them. The local checkout in the development workspace was used only as a reference.
- **Typeface:** Barlow Semi Condensed (SIL Open Font License), packaged by Fontsource.

Only mock USDC (six decimals) is used. The demo does not represent a deployed production program or real-money trading.
