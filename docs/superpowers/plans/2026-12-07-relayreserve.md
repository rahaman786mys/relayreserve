# RelayReserve Implementation Plan

> **For agentic workers:** Execute task by task and verify each boundary before continuing. Steps use checkbox syntax for tracking.

**Goal:** Trade the success of a release, then route a pledged market position to the backup who completes the job after a miss.

**Architecture:** A native Solana program owns release terms and signs CPI to the deployed pm-AMM using a market-specific PDA. A Node client builds instructions, prices and trades via the pm-AMM SDK, and records a reproducible scenario. A Vite board presents the verified transactions and cash flow.

**Tech Stack:** Rust, Solana SBF, pm-AMM SDK, Node, React, TypeScript, Vite, Surfpool.

**Spec:** `docs/superpowers/specs/2026-12-07-relayreserve-design.md`

## Global Constraints

Use six-decimal devnet mUSDC only. No privileged market-outcome or payout-destination parameter. The primary receipt window opens at the pm-AMM expiry. Never expose demo wallet secrets to the web app or the evidence file.

## Review Focus

- Primary and fallback receipts outside their respective windows are rejected.
- The reviewer and the correct maintainer are both required for a receipt.
- A miss with an active recovery window cannot pay either destination without an approved backup receipt.
- Settlement takes the outcome from stored evidence and recognizes the specific linked market.
- A second route call cannot send the same balance twice.

## Program

- [ ] Define the `RELAY001` account in `program/src/state.rs`; bind it and its system-owned authority to the numeric market ID.
- [ ] Implement `open`, `record primary`, `resolve`, `redeem reserve`, `record recovery`, `route reserve` in the program. Use the official SPL token interface and the pm-AMM IDL's three CPI interfaces.
- [ ] Build `relay_reserve.so` with `cargo build-sbf` and run the program's rule tests.

## Client and transactions

- [ ] Implement `client/relay.cjs` for address derivation, instruction encoding and confirmed transaction sending. Use the third-party SDK for trading and standard SPL transfers for pledging.
- [ ] Implement `scripts/rehearse.cjs` to exercise the miss and on-time paths. Advance only isolated validator time; verify unauthorized receipt, early payout rejection, exact redemption, recipient, and replay-safe accounting. Only emit evidence after assertions pass.
- [ ] Preserve the run under `public/rehearsal.json` for a replay with no wallet setup. Document reproduction, roles, trust and component attribution in `README.md`.

## Judge experience

- [ ] Implement `src/App.tsx` and `src/styles.css` as a responsive release board, with selectable transaction steps and both outcomes visible as separate verified runs.
- [ ] Run type-check and production build. Open the board in a browser; verify navigation, transaction IDs, status changes and mobile layout.
