import { useEffect, useState } from 'react';
import { amount, describe, percent, replayUrl, utc } from './replay';
import type { Path, Phase, Replay, Run } from './replay';

const sourceUrl = 'https://github.com/rahaman786mys/relayreserve';
const pathLabels: Record<Path, string> = { shipped: 'Shipped on time', recovery: 'Missed the deadline' };

function ReleaseFork({ replay, path, onSelect }: { replay: Replay; path: Path; onSelect: (path: Path) => void }) {
  const active = replay.runs.find((run) => run.path === path)!;

  return (
    <section className="fork" aria-labelledby="fork-title" data-path={path}>
      <header className="fork-heading">
        <div>
          <p>Release rehearsal</p>
          <h2 id="fork-title">{active.title}</h2>
        </div>
        <span className="cluster"><span aria-hidden="true" />{replay.cluster}</span>
      </header>
      <div className="fork-rail" role="group" aria-label="Choose a recorded outcome">
        <div className="fork-start"><span>Primary<br />deadline</span></div>
        <div className="fork-branches">
          {(['shipped', 'recovery'] as const).map((choice) => {
            const run = replay.runs.find((item) => item.path === choice)!;
            return (
              <button className={`branch branch-${choice}`} key={choice} type="button"
                aria-pressed={path === choice} aria-controls="replay" onClick={() => onSelect(choice)}>
                <span className="branch-verdict">{choice === 'shipped' ? 'YES' : 'NO'}</span>
                <span className="branch-copy">
                  <strong>{pathLabels[choice]}</strong>
                  <small>{choice === 'shipped' ? 'Creator fee returned' : `${amount(run.amounts.paid)} mUSDC to backup`}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="fork-note">Two separate market runs. One set of rules.</p>
    </section>
  );
}

function Timeline({ run, index, onChange }: { run: Run; index: number; onChange: (index: number) => void }) {
  return (
    <nav className="timeline" aria-label="Recorded transactions">
      <ol>
        {run.steps.map(({ id, slot }, stepIndex) => (
          <li key={id}>
            <button type="button" className="timeline-step" aria-current={stepIndex === index ? 'step' : undefined}
              aria-controls="transaction" onClick={() => onChange(stepIndex)}>
              <span className="step-number" aria-hidden="true">{String(stepIndex + 1).padStart(2, '0')}</span>
              <span className="step-copy"><strong>{describe(run, id).title}</strong><small>Slot {slot.toLocaleString('en-US')}</small></span>
              <span className="step-chevron" aria-hidden="true">›</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function ReserveFlow({ run, index }: { run: Run; index: number }) {
  const reached = (id: Phase) => run.steps.slice(0, index + 1).some((step) => step.id === id);
  const missed = run.path === 'recovery';
  const pledged = reached('pledge');
  const redeemed = reached('redeem');
  const routed = reached('route');
  const approved = reached('recovery');
  const { amounts } = run;
  const figures = [
    { label: 'Pledged', value: pledged ? amounts.pledged : null, unit: 'NO shares' },
    { label: 'Redeemed', value: redeemed ? amounts.redeemed : null, unit: 'mUSDC' },
    { label: missed ? 'Paid to backup' : 'Returned to sponsor', value: routed ? missed ? amounts.paid : amounts.returned : null, unit: 'mUSDC' },
  ];
  const status = missed ? [
    'Awaiting the pledge', 'NO shares in reserve', 'Bounty held for approval', 'Bounty available', 'Bounty paid',
  ] : [
    'Awaiting the pledge', 'NO shares in reserve', 'NO shares burned', 'Creator fee can be returned', 'Creator fee returned',
  ];
  const stage = routed ? 4 : missed ? (approved ? 3 : redeemed ? 2 : pledged ? 1 : 0) : (redeemed ? 3 : pledged ? 1 : 0);

  return (
    <section className="reserve-flow" aria-label="Reserve cash flow at this step">
      <div className="reserve-heading">
        <strong>Reserve cash flow</strong>
        <span className="reserve-status">{status[stage]}</span>
      </div>
      <dl className="flow-figures">
        {figures.map(({ label, value, unit }) => (
          <div key={label} data-reached={value !== null}>
            <dt>{label}</dt>
            <dd><strong>{value === null ? '—' : amount(value)}</strong><span>{unit}</span></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Signature({ signature }: { signature: string }) {
  const [copyStatus, setCopyStatus] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(signature);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Select the signature to copy it');
    }
  }

  return (
    <div className="signature">
      <div className="signature-heading">
        <span>Transaction signature</span>
        <button type="button" className="text-button" onClick={copy}>Copy signature</button>
      </div>
      <code>{signature}</code>
      <span className={copyStatus ? 'copy-status' : 'sr-only'} role="status">{copyStatus}</span>
    </div>
  );
}

function Transaction({ run, index, onChange }: { run: Run; index: number; onChange: (index: number) => void }) {
  const step = run.steps[index];
  const { title, actor, effect } = describe(run, step.id);
  const receipt = step.id === 'primary' ? run.receipts.primary : step.id === 'recovery' ? run.receipts.recovery : null;
  const tradeIndex = run.steps.findIndex((item) => item.id === 'trade');

  return (
    <section className="transaction" id="transaction" aria-labelledby="transaction-title">
      <div className="transaction-progress">
        <p>Transaction {index + 1} of {run.steps.length}</p>
        <span className="confirmed"><span aria-hidden="true">✓</span> Confirmed on fork</span>
      </div>
      <h3 id="transaction-title">{title}</h3>
      <p className="effect">{effect}</p>
      <ReserveFlow run={run} index={index} />
      <dl className="transaction-meta">
        <div><dt>Signed or triggered by</dt><dd>{actor}</dd></div>
        <div><dt>Implied YES price</dt><dd>{index < tradeIndex ? percent(run.odds.yesBefore) : `${percent(run.odds.yesBefore)} → ${percent(run.odds.yesAfter)}`}</dd></div>
        <div><dt>Block time</dt><dd>{step.timestamp === null ? 'Unavailable' : utc(step.timestamp)}</dd></div>
      </dl>
      {receipt && (
        <div className="receipt">
          <span>Release digest (SHA-256)</span><code>{receipt.digest}</code>
          <span>Recorded at {utc(receipt.timestamp)}</span>
        </div>
      )}
      <Signature key={step.signature} signature={step.signature} />
      <div className="transaction-nav">
        <button type="button" className="text-button" onClick={() => onChange(0)} disabled={index === 0}>Back to start</button>
        <div>
          <button type="button" className="step-control" onClick={() => onChange(index - 1)} disabled={index === 0}>
            <span aria-hidden="true">‹</span> Previous
          </button>
          <button type="button" className="step-control next" onClick={() => onChange(index + 1)} disabled={index + 1 === run.steps.length}>
            Next <span aria-hidden="true">›</span>
          </button>
        </div>
      </div>
      <p className="sr-only" role="status">{pathLabels[run.path]}. Transaction {index + 1} of {run.steps.length}: {title}.</p>
    </section>
  );
}

function MarketTerms({ replay, run }: { replay: Replay; run: Run }) {
  const addresses = [
    ['Sponsor', run.roles.sponsor], ['Primary maintainer', run.roles.primary],
    ['Reviewer', run.roles.reviewer], ['Backup maintainer', run.roles.backup],
    ['pm-AMM market', run.market], ['RelayReserve state', run.state],
    ['Reserve authority', run.authority], ['RelayReserve program', replay.program],
  ];
  return (
    <details className="terms">
      <summary><span>Market terms and signers</span><span className="terms-path">{pathLabels[run.path]}</span></summary>
      <div className="terms-grid">
        <dl>
          <div><dt>Trading closes</dt><dd>{utc(run.deadlines.tradeClose)}</dd></div>
          <div><dt>Primary deadline</dt><dd>{utc(run.deadlines.primaryDeadline)}</dd></div>
          <div><dt>Recovery deadline</dt><dd>{utc(run.deadlines.recoveryDeadline)}</dd></div>
        </dl>
        <dl>
          {addresses.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><code>{value}</code></dd></div>)}
        </dl>
      </div>
    </details>
  );
}

function Rules() {
  return (
    <section className="rules" id="rules" aria-labelledby="rules-title">
      <h2 id="rules-title">What the program enforces</h2>
      <ol>
        <li><h3>Trade, then attest.</h3><p>Trading closes before the primary maintainer and reviewer can sign. An on-time receipt settles the market to YES. No receipt at the deadline settles it to NO.</p></li>
        <li><h3>Make the miss fund the work.</h3><p>The program redeems pledged NO shares at one mUSDC each on a miss. The reserve pays the named backup only after the backup and reviewer sign a recovery receipt.</p></li>
        <li><h3>Return unused funds.</h3><p>If the primary ships, the losing shares redeem for zero and the sponsor gets the creator fees. If nobody approves a recovery in time, the remaining reserve goes to the sponsor.</p></li>
      </ol>
      <p className="trust-note"><strong>What a receipt proves:</strong> the named parties signed a release digest within the window. The reviewer checks the actual work.</p>
    </section>
  );
}

export function App() {
  const [replay, setReplay] = useState<Replay | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selection, setSelection] = useState<{ path: Path; index: number | null }>({ path: 'recovery', index: null });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(replayUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('Replay unavailable');
        const data = (await response.json()) as Replay;
        if (data.schema !== 1 || !(['recovery', 'shipped'] as const).every((path) => data.runs.some((run) => run.path === path && run.steps.length))) {
          throw new Error('Invalid replay');
        }
        setReplay(data);
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const run = replay?.runs.find(({ path }) => path === selection.path);
  const index = selection.index ?? (run ? run.steps.length - 1 : 0);
  const changeStep = (index: number) => setSelection({ path: selection.path, index });

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="wrap header-inner">
          <a className="brand" href="#top"><img src={`${import.meta.env.BASE_URL}relay.svg`} width="34" height="34" alt="" />RelayReserve</a>
          <nav aria-label="Site"><a href="#replay">Replay</a><a href="#rules">Rules</a><a href={sourceUrl}>Source <span aria-hidden="true">↗</span></a></nav>
        </div>
      </header>
      <main id="main" className="wrap">
        <section className="intro" id="top" aria-labelledby="intro-title">
          <div className="intro-copy">
            <h1 id="intro-title">Trade the deadline.<br />Fund the fallback.</h1>
            <p>A Solana prediction market for software releases. Pledge NO shares before a deadline and turn their winnings into a bounty for the backup maintainer.</p>
            {<a className="start" href="#replay" onClick={() => changeStep(0)}>Start the replay <span aria-hidden="true">↓</span></a>}
          </div>
          {replay && <ReleaseFork replay={replay} path={selection.path} onSelect={(path) => setSelection({ path, index: null })} />}
        </section>
        <section id="replay" className="replay" aria-labelledby="replay-title" data-path={selection.path}>
          <header className="section-heading">
            <div><h2 id="replay-title">Release replay</h2><p>{run ? pathLabels[run.path] : 'Recorded transactions'} · test mUSDC</p></div>
            {replay && <a className="evidence-link" href={replayUrl}>Evidence JSON <span aria-hidden="true">↗</span></a>}
          </header>
          {run && replay ? (
            <>
              <div className="replay-grid">
                <Timeline run={run} index={index} onChange={changeStep} />
                <Transaction run={run} index={index} onChange={changeStep} />
              </div>
              <MarketTerms replay={replay} run={run} />
              <p className="cluster-note">These signatures were confirmed on a local Surfpool fork of Solana devnet. Reproduce the runs with the <a href={sourceUrl}>source and rehearsal script</a>.</p>
            </>
          ) : (
            <p className="empty" role="status">{unavailable ? 'No replay data is available. Run the rehearsal to generate the transaction record.' : 'Loading the recorded transactions…'}</p>
          )}
        </section>
        <Rules />
      </main>
      <footer className="site-footer">
        <div className="wrap"><strong>RelayReserve</strong><span>Built on Solana with Spark’s pm-AMM.</span><a href={sourceUrl}>Source and reproduction ↗</a></div>
      </footer>
    </>
  );
}
