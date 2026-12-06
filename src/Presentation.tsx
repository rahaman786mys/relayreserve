import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import './present.css';

type Scene = { id: string; duration: number; tone?: 'dark' | 'light'; content: ReactNode };

const delay = (value: string) => ({ '--d': value }) as CSSProperties;

const scenes: Scene[] = [
  {
    id: 'slip',
    duration: 3,
    content: (
      <>
        <p className="tag" style={delay('0.1s')}>Solana · pm-AMM</p>
        <h1 className="shout">A release<br />slips.</h1>
      </>
    ),
  },
  {
    id: 'cost',
    duration: 3,
    content: (
      <>
        <h2 className="shout small">The backup<br />is expensive.</h2>
        <p className="tag muted" style={delay('0.5s')}>Nobody budgeted for one.</p>
      </>
    ),
  },
  {
    id: 'turn',
    duration: 3.5,
    content: (
      <>
        <h2 className="shout small">So we made<br />it a market.</h2>
        <span className="sweep" aria-hidden="true" />
      </>
    ),
  },
  {
    id: 'name',
    duration: 4,
    content: (
      <>
        <h1 className="mega gradient">RelayReserve</h1>
        <p className="tag" style={delay('0.6s')}>Trade the deadline. Fund the fallback.</p>
      </>
    ),
  },
  {
    id: 'flow',
    duration: 4.5,
    content: (
      <>
        <p className="tag" style={delay('0.1s')}>One position, one purpose</p>
        <p className="kinetic">
          {['TRADE', 'PLEDGE', 'SIGN', 'SETTLE', 'PAY'].map((word, i) => (
            <span key={word} style={delay(`${0.2 + i * 0.4}s`)}>{word}{i < 4 && <b aria-hidden="true">→</b>}</span>
          ))}
        </p>
      </>
    ),
  },
  {
    id: 'no',
    duration: 3.5,
    content: (
      <>
        <p className="tag" style={delay('0.1s')}>No receipt by the deadline?</p>
        <h2 className="shout small" style={delay('0.4s')}>NO payout<br /><span className="dim">to the company.</span></h2>
      </>
    ),
  },
  {
    id: 'bounty',
    duration: 3.5,
    content: (
      <>
        <p className="tag" style={delay('0.1s')}>Approved recovery receipt?</p>
        <h2 className="shout small" style={delay('0.4s')}>The bounty<br /><span className="mint">moves.</span></h2>
      </>
    ),
  },
  {
    id: 'board',
    duration: 4,
    content: (
      <>
        <div className="board-frame">
          <img src={`${import.meta.env.BASE_URL}replay-board.png`} alt="RelayReserve replay board showing a confirmed transaction, the reserve ledger and the rejected attempts" />
        </div>
        <p className="tag on-frame" style={delay('0.4s')}>Every step a confirmed transaction.</p>
      </>
    ),
  },
  {
    id: 'rejected',
    duration: 4,
    content: (
      <>
        <p className="tag" style={delay('0.1s')}>And the program says no when it should</p>
        <ul className="chips">
          {['WrongWindow', 'WrongSigner', 'RecoveryPending', 'WrongAccount', 'AlreadyExtended'].map((reason, i) => (
            <li key={reason} style={delay(`${0.35 + i * 0.15}s`)}>{reason}</li>
          ))}
        </ul>
      </>
    ),
  },
  {
    id: 'numbers',
    duration: 3.5,
    content: (
      <>
        <p className="figures"><span>2</span> outcomes</p>
        <p className="figures"><span>10</span> transactions each</p>
        <p className="tag muted" style={delay('0.6s')}>On a devnet fork. Against the real pm-AMM.</p>
      </>
    ),
  },
  {
    id: 'end',
    duration: 5.5,
    content: (
      <>
        <h2 className="mega gradient">RelayReserve</h2>
        <p className="tag" style={delay('0.4s')}>A market with a backup plan.</p>
        <p className="links" style={delay('0.8s')}>
          rahaman786mys.github.io/relayreserve<br />
          github.com/rahaman786mys/relayreserve
        </p>
      </>
    ),
  },
];

export function Presentation() {
  const [index, setIndex] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = Number(params.get('present') ?? params.get('trailer'));
    return Number.isInteger(requested) && requested >= 0 && requested < scenes.length ? requested : 0;
  });

  useEffect(() => {
    if (index >= scenes.length - 1) return;
    const timer = window.setTimeout(() => setIndex((value) => value + 1), scenes[index].duration * 1000);
    return () => window.clearTimeout(timer);
  }, [index]);

  const scene = scenes[index];

  return (
    <main className="deck">
      <div className="letterbox" aria-hidden="true" />
      <div className="deck-brand" aria-hidden="true">RelayReserve</div>
      <section className="scene" key={scene.id}>{scene.content}</section>
      <div className="deck-progress" aria-hidden="true">
        {scenes.map((item, i) => (
          <span key={item.id} className={i < index ? 'done' : i === index ? 'active' : undefined} style={{ flex: item.duration }} />
        ))}
      </div>
    </main>
  );
}
