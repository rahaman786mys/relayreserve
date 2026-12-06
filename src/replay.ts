export type Path = 'recovery' | 'shipped';
export type Phase = 'open' | 'seed' | 'trade' | 'pledge' | 'fund' | 'extend' | 'primary' | 'settle' | 'redeem' | 'recovery' | 'route';
export type Step = { id: Phase; signature: string; slot: number; timestamp: number | null };
export type Guard = { label: string; reason: string };
export type Receipt = { digest: string; timestamp: number; artifact: string };

export type Run = {
  path: Path;
  title: string;
  state: string;
  market: string;
  authority: string;
  roles: Record<'sponsor' | 'primary' | 'reviewer' | 'backup' | 'maker' | 'keeper', string>;
  deadlines: { tradeClose: number; primaryDeadline: number; recoveryDeadline: number };
  odds: { yesBefore: number; yesAfter: number };
  steps: Step[];
  guards: Guard[];
  originalPrimary: number;
  extension: number;
  receipts: { primary: Receipt | null; recovery: Receipt | null };
  amounts: Record<'liquidity' | 'spent' | 'pledged' | 'redeemed' | 'funded' | 'fees' | 'paid' | 'returned', string>;
};

export type Replay = {
  schema: 1;
  cluster: string;
  version: string;
  capturedAt: string;
  program: string;
  marketProgram: string;
  mockUsdc: string;
  binaryHash: string;
  runs: Run[];
};

export const replayUrl = `${import.meta.env.BASE_URL}rehearsal.json`;
const units = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const calendar = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' });

export function amount(raw: string | bigint) {
  return units.format(Number(raw) / 1_000_000);
}

export function utc(seconds: number) {
  return `${calendar.format(seconds * 1000)} UTC`;
}

export function date(iso: string) {
  return calendar.format(new Date(iso));
}

export function percent(ratio: number) {
  return `${(ratio * 100).toFixed(1)}%`;
}

export function describe(run: Run, phase: Phase): { title: string; effect: string; actor: string } {
  const { amounts, path } = run;
  const missed = path === 'recovery';
  switch (phase) {
    case 'open': return { title: 'Open the release market', actor: 'Sponsor', effect: 'Set the deadlines and roles. RelayReserve creates a binary pm-AMM market and holds its settlement authority in a program-derived account.' };
    case 'seed': return { title: 'Seed the pool', actor: 'Liquidity provider', effect: `The pool starts with ${amount(amounts.liquidity)} mUSDC and an even YES / NO price.` };
    case 'trade': return { title: 'Buy NO shares', actor: 'Sponsor', effect: `The sponsor trades ${amount(amounts.spent)} mUSDC for ${amount(amounts.pledged)} NO shares. The implied YES price moves from ${percent(run.odds.yesBefore)} to ${percent(run.odds.yesAfter)}.` };
    case 'pledge': return { title: 'Pledge the NO position', actor: 'Sponsor', effect: `Transfer ${amount(amounts.pledged)} NO shares to the reserve. The sponsor gives up custody; only the program can redeem or route them.` };
    case 'fund': return { title: 'Top up the bounty', actor: 'Sponsor', effect: `The sponsor adds ${amount(amounts.funded)} mUSDC to the reserve. The payout can exceed what the NO position redeems for.` };
    case 'extend': return { title: 'Extend the deadline', actor: 'Sponsor + reviewer', effect: missed ? `Both sign a ${run.extension / 60}-minute extension. The primary gets more time to attest before the miss becomes final.` : `Both sign a ${run.extension / 60}-minute extension. The receipt below lands after the original deadline (${utc(run.originalPrimary)}) but inside the new window.` };
    case 'primary': return { title: 'Approve the primary release', actor: 'Primary + reviewer', effect: 'Both sign a release digest after trading closes and before the primary deadline.' };
    case 'settle': return { title: missed ? 'Settle NO at the deadline' : 'Settle YES at the deadline', actor: 'Permissionless keeper', effect: missed ? 'No reviewer-approved receipt was recorded in the primary window. The program settles the linked pm-AMM market to NO.' : 'The program finds a reviewer-approved receipt recorded in the primary window and settles the linked pm-AMM market to YES.' };
    case 'redeem': return { title: 'Redeem the pledged position', actor: 'Permissionless keeper', effect: missed ? `pm-AMM burns the pledged shares and credits ${amount(amounts.redeemed)} mUSDC. The bounty is held until the backup's work is approved.` : `The losing NO shares are burned. They redeem for zero; the ${amount(amounts.fees)} mUSDC creator fee stays in the reserve until it is returned.` };
    case 'recovery': return { title: 'Approve the fallback release', actor: 'Backup + reviewer', effect: 'The nominated backup and the same reviewer sign the fallback digest. The reserve can now pay the backup.' };
    case 'route': return { title: missed ? 'Pay the backup maintainer' : 'Return the creator fee', actor: 'Permissionless keeper', effect: missed ? `${amount(amounts.paid)} mUSDC goes to the nominated backup: ${amount(amounts.redeemed)} from redeemed shares plus ${amount(amounts.fees)} from creator fees.` : `${amount(amounts.returned)} mUSDC goes back to the sponsor. The backup receives zero.` };
  }
}
