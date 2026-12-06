import { useEffect, useState } from 'react';
import { amount, date, describe, percent, replayUrl, utc } from './replay';
import type { Path, Phase, Replay, Run } from './replay';

const sourceUrl = 'https://github.com/rahaman786mys/relayreserve';
const pathLabels: Record<Path, string> = { shipped: 'Shipped on time', recovery: 'Missed the deadline' };
const playInterval = 2200;

type Selection = { path: Path; step: string | null };

function initialSelection(): Selection {
  const [path, step] = window.location.hash.slice(1).split('/');
  return { path: path === 'shipped' ? 'shipped' : 'recovery', step: step || null };
}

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

function Mechanism() {
  return (
    <section className="mechanism" id="how" aria-labelledby="how-title">
      <header className="section-heading reveal">
        <div>
          <h2 id="how-title">A market with a payout valve</h2>
          <p>Three moves turn a forecast into a funded fallback.</p>
        </div>
      </header>
      <ol className="mechanism-grid">
        <li className="reveal">
          <svg className="figure figure-price" viewBox="0 0 220 110" aria-hidden="true">
            <path className="fig-axis" d="M14 96H206M14 96V12" />
            <path className="fig-guide" d="M108 58V96M108 58H14" />
            <path className="fig-curve" d="M18 30c46 0 70 12 90 28s52 30 94 34" />
            <circle className="fig-dot" cx="108" cy="58" r="5" />
          </svg>
          <h3>Price the deadline</h3>
          <p>Traders buy YES or NO on the pm-AMM curve. The price is the market's forecast of an on-time release.</p>
        </li>
        <li className="reveal">
          <svg className="figure figure-receipt" viewBox="0 0 220 110" aria-hidden="true">
            <rect className="fig-receipt" x="54" y="10" width="112" height="76" rx="2" />
            <path className="fig-receipt" d="M54 86l7 5 7-5 7 5 7-5 7 5 7-5 7 5 7-5 7 5 7-5 7 5 7-5 7 5 7-5 7 5 7-5" />
            <path className="fig-line" d="M70 32h80M70 46h62M70 60h70" />
            <circle className="fig-stamp" cx="152" cy="76" r="17" />
            <path className="fig-check" d="M144 76l6 7 11-14" />
          </svg>
          <h3>Sign the receipt</h3>
          <p>The maintainer and reviewer co-sign a release digest inside the window. The chain records who signed and when.</p>
        </li>
        <li className="reveal">
          <svg className="figure figure-fork" viewBox="0 0 220 110" aria-hidden="true">
            <path className="fig-line" d="M14 55h52" />
            <path className="fig-line" d="M66 55c34 0 30-30 60-30h22" />
            <path className="fig-line fig-paid" d="M66 55c34 0 30 30 60 30h22" />
            <circle className="fig-dot" cx="66" cy="55" r="4.5" />
            <rect className="fig-box" x="152" y="12" width="54" height="26" rx="5" />
            <rect className="fig-box" x="152" y="72" width="54" height="26" rx="5" />
            <path className="fig-check" d="M163 25h14M163 85h14" />
          </svg>
          <h3>Fund the fallback</h3>
          <p>On a miss, the pledged NO shares plus fees become the bounty. An approved backup receipt releases it; otherwise it returns.</p>
        </li>
      </ol>
    </section>
  );
}

function ScrollProgress() {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0);
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  return <span className="scroll-progress" style={{ width: `${progress}%` }} aria-hidden="true" />;
}

function Ticker() {
  const terms = ['OPEN', 'TRADE', 'PLEDGE', 'FUND', 'EXTEND', 'ATTEST', 'SETTLE', 'REDEEM', 'ROUTE'];
  return (
    <div className="ticker" aria-hidden="true">
      <div className="ticker-track">
        {[0, 1].map((copy) => (
          <span key={copy}>
            {terms.map((term) => <span className="ticker-item" key={term}>{term}<i /></span>)}
          </span>
        ))}
      </div>
    </div>
  );
}

function Timeline({ run, index, onChange, playing, onToggle }: {
  run: Run; index: number; onChange: (index: number) => void; playing: boolean; onToggle: () => void;
}) {
  return (
    <nav className="timeline" aria-label="Recorded transactions">
      <div className="timeline-head">
        <span>{run.steps.length} confirmed transactions</span>
        <button type="button" className="play-button" aria-pressed={playing} onClick={onToggle}>
          <span className={playing ? 'glyph pause' : 'glyph play'} aria-hidden="true" />
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>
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
      <p className="key-hint">Arrow keys step through the replay.</p>
    </nav>
  );
}

function Ledger({ run }: { run: Run }) {
  const rows: Array<[string, string]> = [
    ['Pledged NO', run.amounts.pledged],
    ['Redeemed', run.amounts.redeemed],
    ['Creator fees', run.amounts.fees],
    ['Funded', run.amounts.funded],
    [run.path === 'recovery' ? 'Paid to backup' : 'Returned to sponsor', run.path === 'recovery' ? run.amounts.paid : run.amounts.returned],
  ];

  return (
    <section className="ledger" aria-label="Reserve ledger">
      <header><strong>Reserve ledger</strong><span>mUSDC</span></header>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label} className={value === '0' ? 'is-zero' : undefined}>
            <dt>{label}</dt>
            <dd key={value} className="pop">{amount(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Guards({ run }: { run: Run }) {
  if (!run.guards.length) return null;

  return (
    <section className="guards" aria-labelledby="guards-title">
      <h3 id="guards-title">Rejected by the program during this run</h3>
      <ul>
        {run.guards.map(({ label, reason }) => (
          <li key={label}><span>{label}</span><code>{reason}</code></li>
        ))}
      </ul>
    </section>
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
    { label: missed ? 'Paid to backup' : 'Returned to sponsor', value: routed ? (missed ? amounts.paid : amounts.returned) : null, unit: 'mUSDC' },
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
        <span className="reserve-status" key={status[stage]}>{status[stage]}</span>
      </div>
      <dl className="flow-figures">
        {figures.map(({ label, value, unit }) => (
          <div key={label} data-reached={value !== null}>
            <dt>{label}</dt>
            <dd><strong key={value ?? 'empty'} className="pop">{value === null ? '—' : amount(value)}</strong><span>{unit}</span></dd>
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
  const odds = index < tradeIndex ? percent(run.odds.yesBefore)
    : index === tradeIndex ? `${percent(run.odds.yesBefore)} → ${percent(run.odds.yesAfter)}`
      : percent(run.odds.yesAfter);
  const progress = ((index + 1) / run.steps.length) * 100;

  return (
    <section className="transaction" id="transaction" aria-labelledby="transaction-title">
      <div className="transaction-progress">
        <p>Transaction {index + 1} of {run.steps.length}</p>
        <span className="confirmed"><span aria-hidden="true">✓</span> Confirmed on fork</span>
      </div>
      <div className="progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
      <div className="transaction-body" key={step.signature}>
        <h3 id="transaction-title">{title}</h3>
        <p className="effect">{effect}</p>
      </div>
      <ReserveFlow run={run} index={index} />
      <dl className="transaction-meta">
        <div><dt>Signed or triggered by</dt><dd>{actor}</dd></div>
        <div><dt>Implied YES price</dt><dd>{odds}</dd></div>
        <div><dt>Block time</dt><dd>{step.timestamp === null ? 'Unavailable' : utc(step.timestamp)}</dd></div>
      </dl>
      {receipt && (
        <div className="receipt">
          <span>Signed artifact</span><code>{receipt.artifact}</code>
          <span>SHA-256 digest</span><code>{receipt.digest}</code>
          <span>Recorded {utc(receipt.timestamp)}</span>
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
      <summary><span>Market terms and evidence</span><span className="terms-path">{pathLabels[run.path]}</span></summary>
      <div className="terms-grid">
        <dl>
          <div><dt>Trading closes</dt><dd>{utc(run.deadlines.tradeClose)}</dd></div>
          <div><dt>Primary deadline</dt><dd>{utc(run.deadlines.primaryDeadline)}</dd></div>
          <div><dt>Recovery deadline</dt><dd>{utc(run.deadlines.recoveryDeadline)}</dd></div>
          <div><dt>Validator</dt><dd>Surfpool {replay.version}, devnet fork</dd></div>
          <div><dt>Evidence captured</dt><dd>{date(replay.capturedAt)}</dd></div>
          <div><dt>Program binary SHA-256</dt><dd><code>{replay.binaryHash}</code></dd></div>
        </dl>
        <dl>
          {addresses.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><code>{value}</code></dd></div>)}
        </dl>
      </div>
    </details>
  );
}

function Stats() {
  const figures: Array<[string, string]> = [
    ['2', 'Outcomes verified'],
    ['20', 'Confirmed transactions'],
    ['5', 'Rejected attempts'],
    ['8', 'Program instructions'],
  ];
  return (
    <section className="stats reveal" aria-label="Project at a glance">
      <dl>
        {figures.map(([value, label]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Rules() {
  return (
    <section className="rules" id="rules" aria-labelledby="rules-title">
      <h2 id="rules-title" className="reveal">What the program enforces</h2>
      <ol>
        <li className="reveal"><h3>Trade, then attest.</h3><p>Trading closes before the primary maintainer and reviewer can sign. An on-time receipt settles the market to YES. No receipt at the deadline settles it to NO.</p></li>
        <li className="reveal"><h3>Make the miss fund the work.</h3><p>The program redeems pledged NO shares at one mUSDC each on a miss. The reserve pays the named backup only after the backup and reviewer sign a recovery receipt.</p></li>
        <li className="reveal"><h3>Return unused funds.</h3><p>If the primary ships, the losing shares redeem for zero and the sponsor gets the creator fees. If nobody approves a recovery in time, the remaining reserve goes to the sponsor.</p></li>
      </ol>
      <p className="trust-note reveal"><strong>What a receipt proves:</strong> the named parties signed a release digest within the window. The reviewer checks the actual work.</p>
    </section>
  );
}

export function App() {
  const [replay, setReplay] = useState<Replay | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selection, setSelection] = useState<Selection>(initialSelection);
  const [playing, setPlaying] = useState(false);
  const run = replay?.runs.find(({ path }) => path === selection.path);
  const index = run
    ? Math.min(run.steps.length - 1, selection.step ? Math.max(0, run.steps.findIndex((step) => step.id === selection.step)) : run.steps.length - 1)
    : 0;
  const step = run?.steps[index];

  function choose(path: Path, nextIndex: number) {
    const target = replay?.runs.find((item) => item.path === path);
    const bounded = Math.max(0, Math.min(nextIndex, (target?.steps.length ?? 1) - 1));
    const stepId = target?.steps[bounded]?.id ?? null;
    setPlaying(false);
    setSelection({ path, step: stepId });
    if (stepId) window.history.replaceState(null, '', `#${path}/${stepId}`);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(replayUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('Replay unavailable');
        const data = (await response.json()) as Replay;
        if (data.schema !== 1 || !(['recovery', 'shipped'] as const).every((path) => data.runs.some((entry) => entry.path === path && entry.steps.length))) {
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

  useEffect(() => {
    if (!playing || !run) return;
    if (index >= run.steps.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const stepId = run.steps[index + 1].id;
      setSelection({ path: run.path, step: stepId });
      window.history.replaceState(null, '', `#${run.path}/${stepId}`);
    }, playInterval);
    return () => window.clearTimeout(timer);
  }, [playing, run, index]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !run) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'ArrowRight' && index < run.steps.length - 1) {
        event.preventDefault();
        choose(run.path, index + 1);
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        choose(run.path, index - 1);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.reveal:not(.in)'));
    if (reduce) {
      nodes.forEach((node) => node.classList.add('in'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.12 });
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [replay]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <ScrollProgress />
        <div className="wrap header-inner">
          <a className="brand" href="#top"><img src={`${import.meta.env.BASE_URL}relay.svg`} width="34" height="34" alt="" />RelayReserve</a>
          <nav aria-label="Site"><a href="#how">How</a><a href="#replay">Replay</a><a href="#rules">Rules</a><a href={sourceUrl}>Source <span aria-hidden="true">↗</span></a></nav>
        </div>
      </header>
      <main id="main">
        <section className="hero-band" id="top" aria-labelledby="intro-title">
          <div className="wrap intro">
          <div className="intro-copy">
            <h1 id="intro-title"><span>Trade the deadline.</span><span>Fund the fallback.</span></h1>
            <p>A Solana prediction market for software releases. Pledge NO shares before a deadline and turn their winnings into a bounty for the backup maintainer.</p>
            <a className="start" href="#replay" onClick={() => choose(selection.path, 0)}>Start the replay <span aria-hidden="true">↓</span></a>
          </div>
          {replay && <ReleaseFork replay={replay} path={selection.path} onSelect={(path) => choose(path, index)} />}
          </div>
          <Ticker />
        </section>
        <div className="wrap">
        <Mechanism />
        <section id="replay" className="replay" aria-labelledby="replay-title" data-path={selection.path}>
          <header className="section-heading reveal">
            <div><h2 id="replay-title">Release replay</h2><p>{run ? pathLabels[run.path] : 'Recorded transactions'} · test mUSDC</p></div>
            {replay && <a className="evidence-link" href={replayUrl}>Evidence JSON <span aria-hidden="true">↗</span></a>}
          </header>
          <p className="sr-only" aria-live="polite">{run && step ? `${pathLabels[run.path]}. Transaction ${index + 1} of ${run.steps.length}: ${describe(run, step.id).title}.` : ''}</p>
          {run && replay ? (
            <>
              <div className="replay-grid reveal">
                <div className="replay-side">
                  <Timeline run={run} index={index} onChange={(next) => choose(run.path, next)} playing={playing} onToggle={() => setPlaying((value) => !value)} />
                  <Ledger run={run} />
                </div>
                <Transaction run={run} index={index} onChange={(next) => choose(run.path, next)} />
              </div>
              <Guards run={run} />
              <MarketTerms replay={replay} run={run} />
              <p className="cluster-note">These signatures were confirmed on a local Surfpool fork of Solana devnet against the deployed pm-AMM program and mock USDC. Reproduce both runs with the <a href={sourceUrl}>source and rehearsal script</a>.</p>
            </>
          ) : (
            <p className="empty" role="status">{unavailable ? 'No replay data is available. Run the rehearsal to generate the transaction record.' : 'Loading the recorded transactions…'}</p>
          )}
        </section>
        <Stats />
        <Rules />
        </div>
      </main>
      <footer className="site-footer">
        <div className="wrap"><strong>RelayReserve</strong><span>Built on Solana with Spark’s pm-AMM.</span><a href={sourceUrl}>Source and reproduction ↗</a></div>
      </footer>
    </>
  );
}
