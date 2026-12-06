import { Fragment, useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import './present.css';

type Scene = { id: string; duration: number; content: ReactNode };

const mechanism = ['Sponsor', 'YES / NO market', 'Pledge NO', 'Reserve', 'Backup'];

const scenes: Scene[] = [
  {
    id: 'title',
    duration: 6,
    content: (
      <>
        <p className="kicker">Solana · pm-AMM</p>
        <h1 className="mega">RelayReserve</h1>
        <p className="lede">Trade the deadline. Fund the fallback.</p>
      </>
    ),
  },
  {
    id: 'problem',
    duration: 8,
    content: (
      <>
        <h2 className="scene-title">A release slips.</h2>
        <p className="line" style={{ '--d': '0.6s' } as CSSProperties}>The team needs a backup maintainer.</p>
        <p className="line accent" style={{ '--d': '1.4s' } as CSSProperties}>Nobody budgeted for one.</p>
      </>
    ),
  },
  {
    id: 'idea',
    duration: 7,
    content: (
      <>
        <h2 className="scene-title wide">So the forecast pays for the fallback.</h2>
        <p className="line" style={{ '--d': '1s' } as CSSProperties}>A pledged NO position becomes the recovery bounty.</p>
      </>
    ),
  },
  {
    id: 'mechanism',
    duration: 14,
    content: (
      <>
        <h2 className="scene-title">One position, one purpose.</h2>
        <div className="flow">
          {mechanism.map((label, i) => (
            <Fragment key={label}>
              {i > 0 && <span className="flow-arrow" style={{ '--d': `${0.4 + i * 0.7}s` } as CSSProperties}>→</span>}
              <div className={`flow-node${i === mechanism.length - 1 ? ' paid' : ''}`} style={{ '--d': `${0.2 + i * 0.7}s` } as CSSProperties}>
                {label}
              </div>
            </Fragment>
          ))}
        </div>
        <p className="note" style={{ '--d': '4s' } as CSSProperties}>On a miss, the NO shares redeem 1:1 into the reserve.</p>
        <p className="note accent" style={{ '--d': '5s' } as CSSProperties}>The backup is paid only with an approved recovery receipt.</p>
      </>
    ),
  },
  {
    id: 'receipts',
    duration: 11,
    content: (
      <>
        <h2 className="scene-title">The chain decides.</h2>
        <ul className="receipts">
          <li style={{ '--d': '0.5s' } as CSSProperties}><span>Primary + reviewer sign</span><b className="yes">YES</b></li>
          <li style={{ '--d': '1.3s' } as CSSProperties}><span>No receipt by the deadline</span><b className="no">NO</b></li>
          <li style={{ '--d': '2.1s' } as CSSProperties}><span>Backup + reviewer sign</span><b className="bounty">BOUNTY</b></li>
        </ul>
        <p className="note" style={{ '--d': '3.2s' } as CSSProperties}>The reviewer checks the work. The program checks the signatures, the time and the money.</p>
      </>
    ),
  },
  {
    id: 'evidence',
    duration: 10,
    content: (
      <>
        <h2 className="scene-title">Verified, not mocked.</h2>
        <ul className="facts">
          <li style={{ '--d': '0.4s' } as CSSProperties}>Both outcomes replayed</li>
          <li style={{ '--d': '0.9s' } as CSSProperties}>Every step a confirmed transaction</li>
          <li style={{ '--d': '1.4s' } as CSSProperties}>Rejected attempts recorded</li>
          <li style={{ '--d': '1.9s' } as CSSProperties}>Exact balances asserted</li>
        </ul>
        <p className="note" style={{ '--d': '2.6s' } as CSSProperties}>Surfpool fork of Solana devnet · the real pm-AMM program · mock USDC</p>
      </>
    ),
  },
  {
    id: 'demo',
    duration: 10,
    content: (
      <>
        <h2 className="scene-title">See it move.</h2>
        <div className="board-frame">
          <img src={`${import.meta.env.BASE_URL}replay-board.png`} alt="RelayReserve replay board showing a confirmed transaction, the reserve ledger and the rejected attempts" />
        </div>
        <p className="note" style={{ '--d': '2.4s' } as CSSProperties}>Every step is a confirmed transaction. The reserve moves with it.</p>
      </>
    ),
  },
  {
    id: 'close',
    duration: 8,
    content: (
      <>
        <h2 className="mega small">RelayReserve</h2>
        <p className="lede">A market with a backup plan.</p>
        <ul className="links">
          <li>rahaman786mys.github.io/relayreserve</li>
          <li>github.com/rahaman786mys/relayreserve</li>
        </ul>
        <p className="note">Built with pm-AMM by Spark · Solana</p>
      </>
    ),
  },
];

export function Presentation() {
  const [index, setIndex] = useState(() => {
    const requested = Number(new URLSearchParams(window.location.search).get('present'));
    return Number.isInteger(requested) && requested >= 0 && requested < scenes.length ? requested : 0;
  });

  useEffect(() => {
    if (index >= scenes.length - 1) return;
    const timer = window.setTimeout(() => setIndex((value) => value + 1), scenes[index].duration * 1000);
    return () => window.clearTimeout(timer);
  }, [index]);

  const scene = scenes[index];

  return (
    <main className="deck" key={scene.id}>
      <div className="deck-brand" aria-hidden="true">RelayReserve</div>
      <section className="scene">{scene.content}</section>
      <div className="deck-progress" aria-hidden="true">
        {scenes.map((item, i) => (
          <span key={item.id} className={i < index ? 'done' : i === index ? 'active' : undefined} style={{ flex: item.duration }} />
        ))}
      </div>
    </main>
  );
}
