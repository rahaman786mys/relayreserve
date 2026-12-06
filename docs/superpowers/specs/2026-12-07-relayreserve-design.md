# RelayReserve: a market that pays for Plan B

Release coordinators need a backup budget when a deadline slips, when it is hardest to raise one. RelayReserve lets a sponsor turn a binary market position into a recovery bounty. A fallback maintainer can see the rules and the conditional budget before they commit to the job.

## Approaches

- A price-floor hedge pays the company and leaves it to arrange recovery. It has a familiar use case and needs an external price feed.
- A deadline oracle makes settlement verifiable. It leaves the payout path to whoever owns the shares.
- **Chosen: a deadline market with a pledged reserve.** The program determines the outcome from a co-signed release receipt and binds the proceeds of pledged NO shares to the fallback job. One chain records the forecast, the missed deadline, the approved recovery and the payout.

## Rules

1. A sponsor names the primary maintainer, reviewer and backup maintainer. The program creates a binary pm-AMM market with a program-derived address as authority. Only mock USDC is supported.
2. Trading closes before the submission window opens. The primary and reviewer must co-sign a nonzero release digest in that window for YES. The receipt records Solana time. Anyone can resolve after the window closes; no outcome parameter is accepted.
3. NO shares transferred to the market authority's token account are irrevocably pledged. On a miss, anyone can redeem them at one mUSDC per share. The authority's share of swap fees also goes into the reserve.
4. The backup and reviewer can co-sign a recovery digest from the primary deadline until the recovery deadline. After NO settlement, the program routes the reserve to that backup's collateral account if it has an approved receipt. An on-time outcome or an expired, unclaimed recovery window routes remaining collateral to the sponsor instead. Repeated redemption and routing handle later deposits without double-paying.

The reviewer is trusted to check the work behind a digest and can refuse to approve it. The chain verifies signatures, time and transfers. The demo does not establish real-world identity, service quality or actual third-party demand.

## Demo

Show the change in implied odds after a pm-AMM trade, nominate the reserve, close the primary window with no receipt, redeem the NO shares, show that an unfinished recovery cannot receive payment, then approve and pay the backup. A second round verifies the on-time branch. Present the verified run from a transaction replay that clearly identifies its cluster; the CLI reproduces it on an isolated validator using the actual pm-AMM program.

## Interface

One release board: a large rail branches from the primary deadline into **Shipped** and **Recovery**. The amount moves through `Pledged shares → Bounty available → Paid` as the reader steps through real transactions. Layout is left-aligned, with the branch rail and selected transaction details side by side on desktop and stacked on phones. Ink blue `#172740`, paper white `#F5F7FD`, violet `#5443C2`, teal `#166859`, and line blue `#CCD5E5`. Oversized tight sans-serif headings, a readable system body face, and tabular metrics. The path and its receipts carry the visual interest.

## Attribution

The release program, CLI, demo board and payout mechanism are new for this event. The MIT-licensed Spark/Predict pm-AMM program and SDK are third-party infrastructure. Development uses the existing checkouts only as references.
