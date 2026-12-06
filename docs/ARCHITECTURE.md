# Architecture

RelayReserve has three layers: an on-chain program that owns the rules, a Node client that builds and sends instructions, and a static replay board that presents verified transactions.

## On-chain program

Native Rust on Solana SBF (`program/`), no framework.

### Accounts

| Account | Seeds | Owner | Purpose |
|---|---|---|---|
| Relay state | `["relay", id_le_u64]` | RelayReserve program | Terms, receipts, outcome and payout totals. Tagged `RELAY001`, 266 bytes. |
| Settlement authority | `["authority", relay_state]` | System program | Signs pm-AMM CPIs. Holds the reserve token accounts. |
| pm-AMM market | `["market", id_le_u64]` under pm-AMM | pm-AMM program | YES/NO market. The id is the only link the program accepts. |
| Reserve ATAs | ATA of authority for mUSDC, YES, NO | SPL Token | Pledged NO shares, redeemed collateral and creator fees. |

The authority is a program-derived address with no private key. Only RelayReserve can sign for it, and only with the seeds of its own relay.

### Instructions

| Tag | Instruction | Required signers | Effect |
|---|---|---|---|
| 0 | `open` | Sponsor | Validates terms, allocates the relay state, creates the pm-AMM market with the authority as market authority. |
| 1 | `record primary` | Primary + reviewer | Stores a nonzero 32-byte release digest and Solana time if now is in `[trade_close, primary_deadline)`. |
| 2 | `resolve` | None (keeper) | After the primary deadline, derives YES/NO from the stored receipt and settles the linked pm-AMM market through the authority. |
| 3 | `redeem` | None (keeper) | Calls pm-AMM `claim_winnings` for the reserve position and adds the measured collateral delta to `redeemed`. Refunds the authority's rent to the sponsor. |
| 4 | `record recovery` | Backup + reviewer | Stores the recovery digest in `[primary_deadline, recovery_deadline)`, only if the primary did not ship. |
| 5 | `route` | None (keeper) | Derives the recipient (sponsor or backup) from stored outcome, receipts and time, then transfers the whole reserve to that recipient's ATA and adds to `routed`. |

Error codes are `RelayReserve: <name>` in program logs: `InvalidTerms`, `WrongAccount`, `WrongWindow`, `WrongSigner`, `InvalidDigest`, `ReceiptExists`, `PrimaryShipped`, `Unresolved`, `RecoveryPending`.

### Invariants

- **No caller-chosen outcome.** `resolve` takes no outcome argument. It reads the stored receipt and the clock, then passes that outcome to pm-AMM.
- **No caller-chosen destination.** `route` derives the recipient from state. The destination ATA is checked against it.
- **One market per relay.** Every pm-AMM CPI checks the market address derived from the relay id.
- **No double payment.** `redeemed` and `routed` grow by measured balance deltas. The reserve is drained, so a second call moves zero.
- **Half-open windows.** Receipts are accepted only inside their window, and a receipt cannot be overwritten.
- **Role separation.** The primary, reviewer and backup must be distinct. The reviewer co-signs both receipts.

### Flow

```mermaid
sequenceDiagram
  participant S as Sponsor
  participant R as RelayReserve
  participant P as pm-AMM
  participant K as Keeper
  S->>R: open (terms, deadlines)
  R->>P: initialize market (authority PDA)
  S->>P: buy NO shares
  S->>R: pledge NO shares
  Note over R: trading closes
  alt release shipped
    S-)R: primary + reviewer sign receipt
    K->>R: resolve
    R->>P: resolve YES
  else deadline missed
    K->>R: resolve
    R->>P: resolve NO
    K->>R: redeem
    R->>P: claim_winnings
    K->>R: route
    R->>R: transfer reserve to backup (only with recovery receipt)
  end
```

## Off-chain

- `client/relay.cjs` derives addresses, builds instruction data with Borsh, wraps pm-AMM SDK market actions, and sends confirmed transactions.
- `scripts/rehearse.cjs` runs against an isolated Surfpool fork of devnet. It installs the compiled program under a fresh keypair, funds local wallets with cheatcodes, advances only the fork's clock, executes both outcomes, asserts the rules, and writes `public/rehearsal.json` only after every assertion passes.
- `src/` is a wallet-free replay over that evidence.

## Trust model

The program enforces signatures, timing and transfers. It does not verify that a maintainer actually shipped software, that a backup did the work, or who a key belongs to: the reviewer is trusted to check the work behind a digest. The rehearsal trusts the Surfpool fork's clock and the deployed devnet pm-AMM program. The demo uses mock USDC and has no real-world value.
