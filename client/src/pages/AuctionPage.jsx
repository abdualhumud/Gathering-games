import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AUCTION, AUCTION_CATEGORIES } from '../data/auction';
import Timer from '../components/Timer';
import { play } from '../sound';
import './AuctionPage.css';

// ═══════════════════════════════════════════════════════════════════════════
//  المزاد — «اذكر أكبر عدد من…». Local, one shared screen run by a judge.
//  pick (board) → bid (teams raise «أقدر أذكر N») → sold (powers) →
//  play (judge counts correct items against the clock) → result → … → over
// ═══════════════════════════════════════════════════════════════════════════

const POINTS = { 1: 200, 2: 400, 3: 600 };
const ORDER = [1, 1, 2, 2, 3, 3];               // 6 lots per category: 2 × 200, 2 × 400, 2 × 600
const TEAM_COLORS = ['#2f62e8', '#ea6a12'];
/** Team colours for text on light surfaces (orange darkened to pass WCAG AA). */
const TEAM_INK = ['#2f62e8', '#c2410c'];
const MAX_BID = 40;
const ROUND_OPTS = [6, 12, 18, 36];
const BID_TIME_OPTS = [0, 10, 15];
const ANS_TIME_OPTS = ['auto', 30, 60, 90];
const other = t => 1 - t;
const fmt = n => n.toLocaleString('en-US');
const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const freshPowers = () => ({ x2: true, minus2: true, steal: true, lock: true });
const freshStats = () => ({ won: 0, failed: 0, topBid: 0, items: 0, powers: 0 });
const autoTime = n => Math.min(120, Math.max(20, 15 + n * 5));

const POWER_INFO = {
  x2:     { label: 'مضاعفة',   short: '2×', who: 'صاحب المزاد', desc: 'النقاط ×٢ — وإذا فشلتم تروح مضاعفة للخصم.' },
  minus2: { label: 'خصم ٢',    short: '−2', who: 'صاحب المزاد', desc: 'ينقص المطلوب منكم إجابتين.' },
  steal:  { label: 'سرقة',     short: null, who: 'الخصم',       desc: 'تأخذون المزاد بنفس الرقم بعد ما يرسى.' },
  lock:   { label: 'قفل',      short: null, who: 'وقت المزايدة', desc: 'مزايدتكم التالية تقفل المزاد، والخصم ما يقدر يزايد.' },
};

function buildBoard(cats) {
  return cats.map(cat => {
    const byLevel = { 1: [], 2: [], 3: [] };
    for (const x of shuffle(AUCTION[cat])) byLevel[x.level].push(x);
    const used = { 1: 0, 2: 0, 3: 0 };
    return {
      cat,
      cells: ORDER.map(level => {
        const list = byLevel[level].length ? byLevel[level] : AUCTION[cat];
        return { level, points: POINTS[level], item: list[used[level]++ % list.length], done: null };
      }),
    };
  });
}

// ── Drawings ───────────────────────────────────────────────────────────────
export function Gavel({ className = '' }) {
  return (
    <svg className={`auc-gavel ${className}`} viewBox="0 0 96 80" aria-hidden="true">
      <rect x="44" y="66" width="46" height="9" rx="4.5" fill="var(--gold-a)" />
      <rect x="50" y="61" width="34" height="7" rx="3" fill="var(--gold-d)" />
      <g className="auc-gavel-arm">
        <rect x="16" y="40" width="52" height="7" rx="3.5" fill="var(--wood)" transform="rotate(-35 42 43)" />
        <g transform="rotate(-35 62 30)">
          <rect x="44" y="18" width="36" height="22" rx="5" fill="var(--accent)" />
          <rect x="41" y="16" width="6" height="26" rx="3" fill="var(--gold-a)" />
          <rect x="77" y="16" width="6" height="26" rx="3" fill="var(--gold-a)" />
        </g>
      </g>
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5" fill="currentColor" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>
  );
}
function StealIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h12M12 7l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 5v14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function PowerGlyph({ id }) {
  if (id === 'lock') return <LockIcon />;
  if (id === 'steal') return <StealIcon />;
  return <span className="auc-ltr">{POWER_INFO[id].short}</span>;
}

/** A team's power token — a small round chip with a label underneath. */
function Token({ id, used, active, onClick, team }) {
  return (
    <button className={`auc-token ${used ? 'used' : ''} ${active ? 'armed' : ''}`} style={{ '--tc': TEAM_COLORS[team] }}
      disabled={used || !onClick} onClick={onClick} title={POWER_INFO[id].desc}>
      <span className="auc-token-disc"><PowerGlyph id={id} /></span>
      <span className="auc-token-label">{POWER_INFO[id].label}</span>
    </button>
  );
}

/** Bidding paddle (the numbered card bidders raise). */
function Paddle({ team, name, value, raised, caption, small }) {
  return (
    <div className={`auc-paddle ${raised ? 'up' : ''} ${small ? 'sm' : ''}`} style={{ '--tc': TEAM_COLORS[team] }}>
      <div className="auc-paddle-head">
        <span className="auc-paddle-val">{value}</span>
        {caption && <span className="auc-paddle-cap">{caption}</span>}
      </div>
      <div className="auc-paddle-handle" />
      <div className="auc-paddle-name">{name}</div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
export default function AuctionPage() {
  const navigate = useNavigate();
  const [names, setNames] = useState(['الفريق الأول', 'الفريق الثاني']);
  const [picked, setPicked] = useState([]);
  const [rounds, setRounds] = useState(12);
  const [bidTime, setBidTime] = useState(10);
  const [ansTime, setAnsTime] = useState('auto');
  const [g, setG] = useState(null);

  const toggle = c => setPicked(p => (p.includes(c) ? p.filter(x => x !== c) : p.length < 6 ? [...p, c] : p));
  const randomCats = () => setPicked(shuffle(AUCTION_CATEGORIES).slice(0, 6));
  const start = () => {
    const cats = [...picked, ...shuffle(AUCTION_CATEGORIES.filter(c => !picked.includes(c)))].slice(0, 6);
    setG({
      names: names.map((n, i) => n.trim().slice(0, 20) || `الفريق ${i + 1}`),
      board: buildBoard(cats), scores: [0, 0], powers: [freshPowers(), freshPowers()],
      stats: [freshStats(), freshStats()], history: [],
      picker: 0, played: 0, total: rounds, bidTime, ansTime,
      phase: 'pick', cell: null,
      bid: 0, bidder: null, turn: 0, bids: [], lockArmed: false,
      needed: 0, mult: 1, lotPowers: {}, count: 0, said: [], paused: false, result: null,
    });
    play('start');
  };

  if (g) return <Game g={g} setG={setG} onExit={() => setG(null)} />;

  return (
    <div className="auc auc-setup-page">
      <header className="auc-bar">
        <button className="auc-back" onClick={() => navigate('/')}>→ الرئيسية</button>
      </header>

      <div className="auc-hero">
        <Gavel className="hero" />
        <div>
          <h1 className="auc-word">المزاد</h1>
          <p className="auc-tag">«اذكر أكبر عدد من…» — زايدوا على الرقم، والأعلى يلتزم فيه قبل ما يخلص الوقت.</p>
        </div>
      </div>

      <div className="auc-setup">
        <section className="auc-card">
          <h2 className="auc-h">الفريقان</h2>
          <div className="auc-teams">
            {names.map((n, i) => (
              <label key={i} className="auc-team-in" style={{ '--tc': TEAM_COLORS[i] }}>
                <span className="auc-team-dot">{i + 1}</span>
                <input maxLength={20} value={n} aria-label={`اسم الفريق ${i + 1}`}
                  onChange={e => setNames(a => a.map((x, j) => (j === i ? e.target.value : x)))} />
              </label>
            ))}
          </div>

          <div className="auc-h-row">
            <h2 className="auc-h">الفئات <small>{picked.length}/6</small></h2>
            <button className="auc-link" onClick={randomCats}>اختيار عشوائي</button>
          </div>
          <p className="auc-note">اختاروا ست فئات، أو اتركوها والباقي يكمل عشوائياً.</p>
          <div className="auc-cats">
            {AUCTION_CATEGORIES.map(c => (
              <button key={c} className={`auc-cat-chip ${picked.includes(c) ? 'on' : ''}`} onClick={() => toggle(c)}
                disabled={!picked.includes(c) && picked.length >= 6}>{c}</button>
            ))}
          </div>

          <div className="auc-opts">
            <div className="auc-opt">
              <span>عدد المزادات</span>
              <div className="auc-seg">
                {ROUND_OPTS.map(n => <button key={n} className={rounds === n ? 'on' : ''} onClick={() => setRounds(n)}>{n === 36 ? 'اللوحة كاملة' : n}</button>)}
              </div>
            </div>
            <div className="auc-opt">
              <span>وقت كل مزايدة</span>
              <div className="auc-seg">
                {BID_TIME_OPTS.map(n => <button key={n} className={bidTime === n ? 'on' : ''} onClick={() => setBidTime(n)}>{n ? `${n} ث` : 'بدون'}</button>)}
              </div>
            </div>
            <div className="auc-opt">
              <span>وقت الإجابة</span>
              <div className="auc-seg">
                {ANS_TIME_OPTS.map(n => <button key={n} className={ansTime === n ? 'on' : ''} onClick={() => setAnsTime(n)}>{n === 'auto' ? 'حسب الرقم' : `${n} ث`}</button>)}
              </div>
            </div>
          </div>
          {/* On one-column layouts the start button follows the options directly
              (a sticky bar there sat on top of the option rows). */}
          <div className="auc-startbar inline">
            <button className="auc-go" onClick={start}>افتح المزاد</button>
          </div>
        </section>

        <aside className="auc-card auc-how">
          <h2 className="auc-h">كيف تلعب</h2>
          <ol className="auc-steps">
            <li><b>اختاروا خانة</b> من اللوحة: ٢٠٠ سهلة، ٤٠٠ متوسطة، ٦٠٠ صعبة. الفريقان يتناوبان على الاختيار.</li>
            <li><b>زايدوا:</b> «أقدر أذكر ٥»… «أقدر ٧!». كل فريق يرفع الرقم أو ينسحب، ويرسى المزاد على صاحب أعلى رقم.</li>
            <li><b>نفّذوا:</b> صاحب المزاد يذكر العدد قبل ما يخلص الوقت، والحكم يضغط ✓ مع كل إجابة صحيحة.</li>
            <li><b>النقاط:</b> نجحتم؟ قيمة الخانة لكم. فشلتم؟ تروح كاملة للخصم.</li>
          </ol>
          <h3 className="auc-h3">القدرات — مرة وحدة لكل فريق</h3>
          <ul className="auc-powers-help">
            {Object.keys(POWER_INFO).map(id => (
              <li key={id}>
                <span className="auc-token-disc mini"><PowerGlyph id={id} /></span>
                <div><b>{POWER_INFO[id].label}</b> <small>({POWER_INFO[id].who})</small><br />{POWER_INFO[id].desc}</div>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <div className="auc-startbar sticky">
        <button className="auc-go" onClick={start}>افتح المزاد</button>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
//  Pure state transitions
// ═══════════════════════════════════════════════════════════════════════════
function sold(s, bidder, bid, extra = {}) {
  return { ...s, ...extra, phase: 'sold', bidder, bid, needed: bid, lockArmed: false, mult: 1, lotPowers: {} };
}

function resolve(s, ok) {
  if (s.phase !== 'play') return s;
  const cell = s.board[s.cell.c].cells[s.cell.r];
  const pts = cell.points * s.mult;
  const receiver = ok ? s.bidder : other(s.bidder);
  const scores = s.scores.map((v, i) => (i === receiver ? v + pts : v));
  const board = s.board.map((col, ci) => (ci !== s.cell.c ? col
    : { ...col, cells: col.cells.map((x, ri) => (ri === s.cell.r ? { ...x, done: receiver } : x)) }));
  const stats = s.stats.map((st, i) => (i !== s.bidder ? st : {
    ...st, won: st.won + (ok ? 1 : 0), failed: st.failed + (ok ? 0 : 1),
    topBid: Math.max(st.topBid, s.bid), items: st.items + s.count,
  }));
  const history = [...s.history, { cat: s.board[s.cell.c].cat, prompt: cell.item.prompt, team: s.bidder, needed: s.needed, count: s.count, ok, pts, receiver }];
  return { ...s, phase: 'result', scores, board, stats, history, played: s.played + 1, paused: false, result: { ok, pts, receiver } };
}

// ═══════════════════════════════════════════════════════════════════════════
function Game({ g, setG, onExit }) {
  const [showRef, setShowRef] = useState(false);
  const [pad, setPad] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const cell = g.cell ? g.board[g.cell.c].cells[g.cell.r] : null;
  const cat = g.cell ? g.board[g.cell.c].cat : '';
  const timeLimit = g.ansTime === 'auto' ? autoTime(g.needed) : g.ansTime;
  const lotKey = g.cell ? `${g.played}-${g.cell.c}-${g.cell.r}` : '';

  // Sounds follow phase changes (keeps the state updaters pure).
  useEffect(() => {
    if (g.phase === 'sold') play('buzz');
    else if (g.phase === 'result') play(g.result?.ok ? 'correct' : 'wrong');
    else if (g.phase === 'over') play('win');
  }, [g.phase, g.result]);

  const upd = fn => setG(s => fn(s));

  // ── pick ──
  const pick = (c, r) => {
    if (g.phase !== 'pick' || g.board[c].cells[r].done !== null) return;
    setShowRef(false); setPad(true);
    upd(s => ({ ...s, phase: 'bid', cell: { c, r }, bid: 0, bidder: null, turn: s.picker, bids: [], lockArmed: false, locked: false, mult: 1, lotPowers: {}, needed: 0, count: 0, said: [], result: null }));
    play('start');
  };

  // ── bid ──
  const raise = n => {
    if (n <= g.bid || n > MAX_BID) return;
    setPad(false);
    play('tick');
    upd(s => {
      if (s.phase !== 'bid' || n <= s.bid) return s;
      const bids = [...s.bids, { team: s.turn, n, bid: s.bid, bidder: s.bidder }];
      if (s.lockArmed) {
        const powers = s.powers.map((p, i) => (i === s.turn ? { ...p, lock: false } : p));
        const stats = s.stats.map((st, i) => (i === s.turn ? { ...st, powers: st.powers + 1 } : st));
        return sold(s, s.turn, n, { powers, stats, bids, locked: true });
      }
      return { ...s, bid: n, bidder: s.turn, turn: other(s.turn), bids };
    });
  };
  const undoBid = () => upd(s => {
    if (s.phase !== 'bid' || !s.bids.length) return s;
    const last = s.bids[s.bids.length - 1];
    return { ...s, bids: s.bids.slice(0, -1), bid: last.bid, bidder: last.bidder, turn: last.team, lockArmed: false };
  });
  const withdraw = useCallback(() => setG(s => (s.phase === 'bid' && s.bid > 0 ? sold(s, s.bidder, s.bid, { locked: false }) : s)), [setG]);
  const armLock = () => upd(s => (s.phase === 'bid' && s.powers[s.turn].lock ? { ...s, lockArmed: !s.lockArmed } : s));

  // ── sold: powers ──
  const spendPower = (team, id) => upd(s => {
    if (s.phase !== 'sold' || !s.powers[team][id]) return s;
    const powers = s.powers.map((p, i) => (i === team ? { ...p, [id]: false } : p));
    const stats = s.stats.map((st, i) => (i === team ? { ...st, powers: st.powers + 1 } : st));
    if (id === 'x2') return { ...s, powers, stats, mult: 2, lotPowers: { ...s.lotPowers, x2: team } };
    if (id === 'minus2') return { ...s, powers, stats, needed: Math.max(1, s.needed - 2), lotPowers: { ...s.lotPowers, minus2: team } };
    if (id === 'steal') {
      // The stealer takes the lot at the same number; powers the old owner spent on it are refunded.
      const refunded = powers.map((p, i) => (i !== s.bidder ? p : {
        ...p, x2: p.x2 || s.lotPowers.x2 === i, minus2: p.minus2 || s.lotPowers.minus2 === i,
      }));
      return { ...s, powers: refunded, stats, bidder: team, needed: s.bid, mult: 1, lotPowers: { stolen: true } };
    }
    return s;
  });
  const startClock = () => { setShowRef(false); upd(s => (s.phase === 'sold' ? { ...s, phase: 'play', count: 0, said: [], paused: false } : s)); play('start'); };

  // ── play: judge counts ──
  const plusOne = useCallback((refIdx) => {
    play('tick');
    setG(s => {
      if (s.phase !== 'play') return s;
      let said = s.said;
      if (refIdx !== undefined) {
        if (said.includes(refIdx)) {   // tapping a reference chip again un-counts it
          return { ...s, said: said.filter(x => x !== refIdx), count: Math.max(0, s.count - 1) };
        }
        said = [...said, refIdx];
      }
      const next = { ...s, said, count: s.count + 1 };
      return next.count >= next.needed ? resolve(next, true) : next;
    });
  }, [setG]);
  const minusOne = useCallback(() => setG(s => (s.phase === 'play' && s.count > 0 ? { ...s, count: s.count - 1 } : s)), [setG]);
  const fail = useCallback(() => setG(s => resolve(s, false)), [setG]);
  const togglePause = () => upd(s => ({ ...s, paused: !s.paused }));

  // Keyboard for laptop/TV judges: Space/Enter = +1, Backspace = −1.
  useEffect(() => {
    if (g.phase !== 'play') return undefined;
    const onKey = e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); plusOne(); }
      else if (e.key === 'Backspace') { e.preventDefault(); minusOne(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [g.phase, plusOne, minusOne]);

  // ── result → next ──
  const next = () => {
    setShowRef(false);
    upd(s => {
      const boardFull = s.board.every(col => col.cells.every(x => x.done !== null));
      if (s.played >= s.total || boardFull) return { ...s, phase: 'over', cell: null };
      return { ...s, phase: 'pick', cell: null, picker: other(s.picker), result: null };
    });
  };
  const adjustScore = (t, d) => upd(s => ({ ...s, scores: s.scores.map((v, i) => (i === t ? v + d : v)) }));

  if (g.phase === 'over') return <GameOver g={g} onExit={onExit} />;

  const activeTeam = g.phase === 'pick' ? g.picker : g.phase === 'bid' ? g.turn : g.bidder;

  const scorebar = (
    <div className="auc-scorebar">
      {g.names.map((n, i) => (
        <div key={i} className={`auc-plate ${activeTeam === i ? 'turn' : ''}`} style={{ '--tc': TEAM_COLORS[i] }}>
          <div className="auc-plate-main">
            <span className="auc-plate-name">{n}</span>
            <span className="auc-plate-score">{fmt(g.scores[i])}</span>
          </div>
          <div className="auc-plate-pw">
            {Object.keys(POWER_INFO).map(id => (
              <span key={id} className={`auc-pw-dot ${g.powers[i][id] ? '' : 'used'}`} title={POWER_INFO[id].label}><PowerGlyph id={id} /></span>
            ))}
          </div>
          {adjust && (
            <div className="auc-adjust">
              <button className="auc-ltr" onClick={() => adjustScore(i, -100)}>−100</button>
              <button className="auc-ltr" onClick={() => adjustScore(i, 100)}>+100</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="auc auc-game">
      <header className="auc-bar">
        <button className="auc-back" onClick={onExit}>✕ إنهاء</button>
        <span className="auc-round">المزاد <b>{Math.min(g.played + (g.phase === 'result' ? 0 : 1), g.total)}</b> من {g.total}</span>
        <button className={`auc-back ${adjust ? 'on' : ''}`} onClick={() => setAdjust(v => !v)}>تعديل النقاط</button>
      </header>

      {scorebar}

      {g.phase === 'pick' && (
        <section className="auc-board-wrap">
          <p className="auc-turn-line"><i style={{ background: TEAM_COLORS[g.picker] }} />دور <b style={{ color: TEAM_INK[g.picker] }}>{g.names[g.picker]}</b> — اختاروا خانة للمزاد</p>
          <div className="auc-board">
            {g.board.map((col, c) => (
              <div className="auc-row" key={col.cat}>
                <div className="auc-row-cat">{col.cat}</div>
                <div className="auc-row-cells">
                  {col.cells.map((x, r) => (
                    <button key={r} className={`auc-cell lv${x.level} ${x.done !== null ? 'done' : ''}`}
                      style={x.done !== null ? { '--tc': TEAM_COLORS[x.done] } : undefined}
                      disabled={x.done !== null} onClick={() => pick(c, r)}
                      aria-label={x.done !== null ? `${col.cat} ${x.points} — مُباع` : `${col.cat} ${x.points}`}>
                      {x.done === null ? <><b>{x.points}</b><small>{x.level === 1 ? 'سهل' : x.level === 2 ? 'متوسط' : 'صعب'}</small></> : <span className="auc-sold-mark">مُباع</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {cell && g.phase !== 'pick' && (
        <section className="auc-lot">
          <div className="auc-lot-head">
            <span className="auc-lot-pill">{cat}</span>
            <span className="auc-lot-val">{fmt(cell.points * g.mult)} <small>نقطة</small>{g.mult === 2 && <em className="auc-ltr">2×</em>}</span>
          </div>
          <p className="auc-lot-kicker">اذكر أكبر عدد من</p>
          <h2 className="auc-lot-prompt">{cell.item.prompt}</h2>

          {g.phase === 'bid' && (
            <BidStage g={g} pad={pad} setPad={setPad} raise={raise} withdraw={withdraw} undoBid={undoBid} armLock={armLock} />
          )}

          {g.phase === 'sold' && (
            <div className="auc-sold">
              <div className="auc-sold-banner">
                <Gavel className="strike" />
                <div>
                  <p className="auc-sold-k">{g.lotPowers.stolen ? 'سُرق المزاد!' : g.locked ? 'قُفل المزاد!' : 'رسى المزاد!'}</p>
                  <p className="auc-sold-t"><b style={{ color: TEAM_INK[g.bidder] }}>{g.names[g.bidder]}</b> {g.lotPowers.stolen ? 'أخذوه' : 'يلتزمون'} بذكر <span className="auc-num-big">{g.needed}</span></p>
                </div>
              </div>
              <div className="auc-sold-powers">
                <div className="auc-pw-group" style={{ '--tc': TEAM_COLORS[g.bidder] }}>
                  <span className="auc-pw-who">{g.names[g.bidder]}</span>
                  <div className="auc-pw-row">
                    <Token id="x2" team={g.bidder} used={!g.powers[g.bidder].x2} active={g.mult === 2}
                      onClick={g.mult === 1 ? () => spendPower(g.bidder, 'x2') : null} />
                    <Token id="minus2" team={g.bidder} used={!g.powers[g.bidder].minus2} active={g.lotPowers.minus2 !== undefined}
                      onClick={g.needed > 1 && g.lotPowers.minus2 === undefined ? () => spendPower(g.bidder, 'minus2') : null} />
                  </div>
                </div>
                <div className="auc-pw-group" style={{ '--tc': TEAM_COLORS[other(g.bidder)] }}>
                  <span className="auc-pw-who">{g.names[other(g.bidder)]}</span>
                  <div className="auc-pw-row">
                    <Token id="steal" team={other(g.bidder)} used={!g.powers[other(g.bidder)].steal}
                      onClick={() => spendPower(other(g.bidder), 'steal')} />
                  </div>
                </div>
              </div>
              <p className="auc-rule">نجاح = <b>{fmt(cell.points * g.mult)}</b> لـ {g.names[g.bidder]} · فشل = تروح لـ {g.names[other(g.bidder)]}</p>
              <button className="auc-go" onClick={startClock}>ابدأ الوقت · {timeLimit} ثانية</button>
            </div>
          )}

          {g.phase === 'play' && (
            <div className="auc-play">
              <div className="auc-play-top">
                <span className="auc-play-team" style={{ '--tc': TEAM_COLORS[g.bidder] }}>{g.names[g.bidder]}</span>
                <Timer key={lotKey + g.needed} duration={timeLimit} running={!g.paused} onEnd={fail} />
                <button className="auc-ghost" onClick={togglePause}>{g.paused ? 'استئناف' : 'إيقاف مؤقت'}</button>
              </div>
              <div className="auc-counter" aria-live="polite">
                <span className="auc-count">{g.count}</span>
                <span className="auc-count-of">من {g.needed}</span>
              </div>
              {g.needed <= 40 && (
                <div className="auc-pips">{Array.from({ length: g.needed }, (_, i) => <i key={i} className={i < g.count ? 'on' : ''} />)}</div>
              )}
              <button className="auc-plus" onClick={() => plusOne()} disabled={g.paused}>
                <span>✓</span> إجابة صحيحة
              </button>
              <div className="auc-play-tools">
                <button className="auc-ghost" onClick={minusOne} disabled={g.count === 0}>تراجع</button>
                <button className="auc-ghost" onClick={() => setShowRef(v => !v)}>{showRef ? 'إخفاء الإجابات' : 'إجابات مرجعية'}</button>
                <button className="auc-ghost danger" onClick={fail}>ما قدروا</button>
              </div>
              {showRef && (
                <div className="auc-ref">
                  <p>اضغط على الإجابة إذا قالوها — تنحسب تلقائياً. أي إجابة صحيحة أخرى تنحسب بزر ✓.</p>
                  <div className="auc-ref-chips">
                    {cell.item.answers.map((a, i) => (
                      <button key={a + i} className={g.said.includes(i) ? 'on' : ''} onClick={() => plusOne(i)}>{a}</button>
                    ))}
                  </div>
                </div>
              )}
              <p className="auc-kbd">لوحة المفاتيح: المسافة تحسب إجابة · Backspace للتراجع</p>
            </div>
          )}

          {g.phase === 'result' && g.result && (
            <div className={`auc-result ${g.result.ok ? 'ok' : 'no'}`}>
              <div className="auc-verdict">
                <span className="auc-verdict-mark">{g.result.ok ? '✓' : '✕'}</span>
                <div>
                  <p className="auc-verdict-k">{g.result.ok ? 'نجحوا!' : 'ما وصلوا'}</p>
                  <p className="auc-verdict-t">{g.names[g.bidder]} ذكروا {g.count} من {g.needed}</p>
                </div>
              </div>
              <p className="auc-award" style={{ '--tc': TEAM_COLORS[g.result.receiver] }}>
                <b className="auc-ltr">+{fmt(g.result.pts)}</b> لـ {g.names[g.result.receiver]}
              </p>
              <button className="auc-ghost" onClick={() => setShowRef(v => !v)}>{showRef ? 'إخفاء الإجابات' : 'عرض الإجابات المرجعية'}</button>
              {showRef && <div className="auc-ref"><div className="auc-ref-chips static">{cell.item.answers.map((a, i) => <span key={a + i} className={g.said.includes(i) ? 'on' : ''}>{a}</span>)}</div></div>}
              <button className="auc-go" onClick={next}>{g.played >= g.total ? 'النتيجة النهائية' : 'المزاد التالي'}</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

// ── Bidding stage ──────────────────────────────────────────────────────────
function BidStage({ g, pad, setPad, raise, withdraw, undoBid, armLock }) {
  const t = g.turn;
  const opening = g.bid === 0;
  const padNums = Array.from({ length: 15 }, (_, i) => g.bid + 1 + i).filter(n => n <= MAX_BID);
  const canLock = g.powers[t].lock && !opening;

  return (
    <div className="auc-bid">
      <div className="auc-bid-stage">
        <Paddle team={0} name={g.names[0]} value={g.bidder === 0 ? g.bid : '—'} raised={t === 0} caption={t === 0 ? 'دوركم' : g.bidder === 0 ? 'الأعلى' : ''} />
        <div className="auc-bid-center">
          <span className="auc-bid-k">{opening ? 'افتتاح المزاد' : 'أعلى مزايدة'}</span>
          <span className="auc-bid-num">{opening ? '؟' : g.bid}</span>
          {!opening && <span className="auc-bid-by" style={{ color: TEAM_INK[g.bidder] }}>{g.names[g.bidder]}</span>}
          {g.bidTime > 0 && !opening && (
            <div className="auc-bid-timer">
              <Timer key={`${g.bids.length}`} duration={g.bidTime} running onEnd={withdraw} />
            </div>
          )}
        </div>
        <Paddle team={1} name={g.names[1]} value={g.bidder === 1 ? g.bid : '—'} raised={t === 1} caption={t === 1 ? 'دوركم' : g.bidder === 1 ? 'الأعلى' : ''} />
      </div>

      <p className="auc-say" style={{ '--tc': TEAM_COLORS[t] }}>
        <b>{g.names[t]}</b>: {opening ? 'افتحوا المزاد — «أقدر أذكر…»' : `تزايدون على ${g.bid}؟ أو تنسحبون؟`}
      </p>
      {g.lockArmed && <p className="auc-lock-note"><LockIcon /> القفل مفعّل: المزايدة التالية تقفل المزاد على {g.names[t]}.</p>}

      {!opening && (
        <div className="auc-raises">
          {[1, 2, 5].map(d => (
            <button key={d} className="auc-raise" style={{ '--tc': TEAM_COLORS[t] }} disabled={g.bid + d > MAX_BID} onClick={() => raise(g.bid + d)}>
              <small className="auc-ltr">+{d}</small><b>أقدر {g.bid + d}</b>
            </button>
          ))}
          <button className={`auc-raise ghost ${pad ? 'on' : ''}`} onClick={() => setPad(v => !v)}><small>رقم</small><b>آخر…</b></button>
        </div>
      )}

      {(pad || opening) && (
        <div className="auc-pad" style={{ '--tc': TEAM_COLORS[t] }}>
          {padNums.map(n => <button key={n} onClick={() => raise(n)}>{n}</button>)}
        </div>
      )}

      <div className="auc-bid-actions">
        {!opening && (
          <button className="auc-withdraw" onClick={withdraw}>
            انسحب <small>— يرسى على {g.names[g.bidder]} بـ {g.bid}</small>
          </button>
        )}
        <div className="auc-bid-minor">
          <Token id="lock" team={t} used={!g.powers[t].lock} active={g.lockArmed} onClick={canLock ? armLock : null} />
          <button className="auc-ghost" onClick={undoBid} disabled={!g.bids.length}>تراجع عن آخر مزايدة</button>
        </div>
      </div>
    </div>
  );
}

// ── Game over ──────────────────────────────────────────────────────────────
function GameOver({ g, onExit }) {
  const [a, b] = g.scores;
  const winner = a === b ? null : a > b ? 0 : 1;
  const rows = [
    ['مزادات نجحت', st => st.won],
    ['مزادات فشلت', st => st.failed],
    ['أعلى رقم التزموا فيه', st => st.topBid || '—'],
    ['إجابات صحيحة', st => st.items],
    ['قدرات مستخدمة', st => `${st.powers}/4`],
  ];
  return (
    <div className="auc auc-over">
      <header className="auc-bar"><button className="auc-back" onClick={onExit}>→ إعداد جديد</button></header>
      <div className="auc-over-hero">
        <Gavel className="strike big" />
        <p className="auc-over-k">انتهى المزاد</p>
        <h1 className="auc-over-t">{winner === null ? 'تعادل!' : <>الفوز لـ <span style={{ color: TEAM_INK[winner] }}>{g.names[winner]}</span></>}</h1>
      </div>
      <div className="auc-over-paddles">
        {g.names.map((n, i) => (
          <Paddle key={i} team={i} name={n} value={fmt(g.scores[i])} raised={winner === i} caption={winner === i ? 'الفائز' : ''} />
        ))}
      </div>
      <section className="auc-card auc-stats">
        <table>
          <thead><tr><th /> {g.names.map((n, i) => <th key={i} style={{ color: TEAM_INK[i] }}>{n}</th>)}</tr></thead>
          <tbody>{rows.map(([label, f]) => <tr key={label}><td>{label}</td>{g.stats.map((st, i) => <td key={i}>{f(st)}</td>)}</tr>)}</tbody>
        </table>
      </section>
      {g.history.length > 0 && (
        <section className="auc-card auc-log">
          <h2 className="auc-h">سجل المزادات</h2>
          <ol>
            {g.history.map((h, i) => (
              <li key={i}>
                <span className={`auc-log-mark ${h.ok ? 'ok' : 'no'}`}>{h.ok ? '✓' : '✕'}</span>
                <span className="auc-log-txt"><b style={{ color: TEAM_INK[h.team] }}>{g.names[h.team]}</b> · {h.prompt} <small>({h.count}/{h.needed})</small></span>
                <span className="auc-log-pts auc-ltr" style={{ color: TEAM_INK[h.receiver] }}>+{fmt(h.pts)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="auc-startbar static"><button className="auc-go" onClick={onExit}>مزاد جديد</button></div>
    </div>
  );
}
