import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AUCTION, AUCTION_CATEGORIES } from '../data/auction';
import Timer from '../components/Timer';
import { play } from '../sound';
import './AuctionPage.css';

const POINTS = { 1: 200, 2: 400, 3: 600 };
const ORDER = [1, 2, 3, 1, 2, 3];          // 6 cells per category: 2 × 200, 2 × 400, 2 × 600
const TEAM_COLORS = ['#2f62e8', '#ea6a12'];
const POWERS = { x2: '2× مضاعفة', minus2: '−2 تخفيف', steal: '🏴‍☠️ سرقة', lock: '🔒 قفل' };
const other = t => 1 - t;
const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const fresh = () => ({ x2: true, minus2: true, steal: true, lock: true });

function buildBoard(cats) {
  return cats.map(cat => {
    const byLevel = { 1: shuffle(AUCTION[cat].filter(x => x.level === 1)), 2: shuffle(AUCTION[cat].filter(x => x.level === 2)), 3: shuffle(AUCTION[cat].filter(x => x.level === 3)) };
    const used = { 1: 0, 2: 0, 3: 0 };
    return { cat, cells: ORDER.map(level => {
      const list = byLevel[level];
      const item = list[used[level]++ % list.length];
      return { level, points: POINTS[level], item, done: null };
    }) };
  });
}

export default function AuctionPage() {
  const navigate = useNavigate();
  const [names, setNames] = useState(['الفريق الأول', 'الفريق الثاني']);
  const [picked, setPicked] = useState([]);
  const [count, setCount] = useState(12);
  const [g, setG] = useState(null);

  const toggle = c => setPicked(p => (p.includes(c) ? p.filter(x => x !== c) : p.length < 6 ? [...p, c] : p));
  const start = () => {
    const cats = picked.length === 6 ? picked : shuffle(AUCTION_CATEGORIES).slice(0, 6);
    setG({
      names: names.map((n, i) => n.trim().slice(0, 20) || `الفريق ${i + 1}`),
      board: buildBoard(cats), scores: [0, 0], powers: [fresh(), fresh()],
      picker: 0, played: 0, total: count, phase: 'pick', cell: null,
      bid: 0, bidder: null, turn: 0, needed: 0, mult: 1, log: null,
    });
    play('start');
  };

  if (!g) {
    return (
      <div className="auc">
        <button className="auc-back" onClick={() => navigate('/')}>→ الرئيسية</button>
        <h1 className="auc-title">المزاد</h1>
        <p className="auc-sub">سؤال «اذكر…»، والفريقان يتزايدان: «أقدر أذكر ٧!». أعلى مزايد يلتزم بالرقم قبل ما يخلص الوقت — وإذا فشل، النقاط تروح للخصم.</p>
        <div className="auc-card">
          <h3>الفريقان</h3>
          <div className="auc-row">
            {names.map((n, i) => (
              <input key={i} className="input-field" style={{ borderColor: TEAM_COLORS[i] }} maxLength={20} value={n}
                onChange={e => setNames(a => a.map((x, j) => (j === i ? e.target.value : x)))} />
            ))}
          </div>
          <h3>الفئات ({picked.length}/6 — أو اتركها فارغة لاختيار عشوائي)</h3>
          <div className="auc-row wrap">
            {AUCTION_CATEGORIES.map(c => <button key={c} className={`auc-chip ${picked.includes(c) ? 'on' : ''}`} onClick={() => toggle(c)}>{c}</button>)}
          </div>
          <h3>عدد الأسئلة</h3>
          <div className="auc-row">
            {[6, 12, 18].map(n => <button key={n} className={`auc-chip ${count === n ? 'on' : ''}`} onClick={() => setCount(n)}>{n}</button>)}
          </div>
          <button className="auc-go" onClick={start}>ابدأ المزاد</button>
        </div>
      </div>
    );
  }

  return <Game g={g} setG={setG} onExit={() => setG(null)} />;
}

function Game({ g, setG, onExit }) {
  const [showAnswers, setShowAnswers] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const cell = g.cell ? g.board[g.cell.c].cells[g.cell.r] : null;
  const maxBid = cell ? Math.max(g.bid + 1, Math.min(15, Math.max(cell.item.answers.length, 8))) : 0;
  const timeLimit = Math.min(90, 15 + g.needed * 6);

  const upd = patch => setG(s => ({ ...s, ...patch }));
  const pick = (c, r) => {
    const x = g.board[c].cells[r];
    if (x.done !== null || g.phase !== 'pick') return;
    setShowAnswers(false);
    upd({ phase: 'bid', cell: { c, r }, bid: 0, bidder: null, turn: g.picker, mult: 1, needed: 0 });
  };
  const raise = n => {
    if (n <= g.bid) return;
    upd({ bid: n, bidder: g.turn, turn: other(g.turn) });
    play('buzz');
  };
  const endBidding = (winner, bid) => { upd({ phase: 'ready', bidder: winner, bid, needed: bid }); play('correct'); };
  const withdraw = () => { if (g.bid >= 1) endBidding(g.bidder, g.bid); };
  const spend = (team, key, extra = {}) => setG(s => {
    const powers = s.powers.map((p, i) => (i === team ? { ...p, [key]: false } : p));
    return { ...s, powers, ...extra };
  });
  const lock = () => {
    if (!g.powers[g.turn].lock) return;
    const t = g.turn; const b = g.bid + 1;
    spend(t, 'lock', { phase: 'ready', bidder: t, bid: b, needed: b });
  };
  const x2 = () => { if (g.powers[g.bidder].x2 && g.mult === 1) spend(g.bidder, 'x2', { mult: 2 }); };
  const minus2 = () => { if (g.powers[g.bidder].minus2 && g.needed > 1) spend(g.bidder, 'minus2', { needed: Math.max(1, g.needed - 2) }); };
  const steal = () => {
    const t = other(g.bidder);
    if (g.powers[t].steal) spend(t, 'steal', { bidder: t });
  };
  const startTimer = () => { upd({ phase: 'play' }); setTimerRunning(true); };
  const finishPlay = () => { setTimerRunning(false); setG(s => (s.phase === 'play' ? { ...s, phase: 'judge' } : s)); };
  const judge = ok => {
    const pts = cell.points * g.mult;
    const receiver = ok ? g.bidder : other(g.bidder);
    const scores = g.scores.map((s, i) => (i === receiver ? s + pts : s));
    const board = g.board.map((col, ci) => ({ ...col, cells: col.cells.map((x, ri) => (ci === g.cell.c && ri === g.cell.r ? { ...x, done: receiver } : x)) }));
    play(ok ? 'correct' : 'wrong');
    const played = g.played + 1;
    setG(s => ({ ...s, scores, board, played, phase: played >= s.total ? 'over' : 'pick', cell: null, picker: other(s.picker),
      log: `${ok ? '✅' : '❌'} ${s.names[s.bidder]} ${ok ? 'نجح' : 'فشل'} — ${pts} نقطة لـ ${s.names[receiver]}` }));
    setShowAnswers(false);
  };

  const scoreboard = (
    <div className="auc-score">
      {g.names.map((n, i) => (
        <div key={i} className={`auc-plate ${(g.phase === 'pick' && g.picker === i) || (g.phase === 'bid' && g.turn === i) ? 'turn' : ''}`} style={{ '--tc': TEAM_COLORS[i] }}>
          <b>{n}</b><span>{g.scores[i].toLocaleString('en-US')}</span>
          <small>{Object.entries(g.powers[i]).filter(([, v]) => v).map(([k]) => POWERS[k].split(' ')[0]).join(' ')}</small>
        </div>
      ))}
    </div>
  );

  if (g.phase === 'over') {
    const [a, b] = g.scores;
    return (
      <div className="auc">
        <h1 className="auc-title">انتهى المزاد</h1>
        {scoreboard}
        <h2 className="auc-win">{a === b ? 'تعادل!' : `🏆 ${g.names[a > b ? 0 : 1]} يفوز`}</h2>
        <button className="auc-go" onClick={onExit}>لعب مرة أخرى</button>
      </div>
    );
  }

  return (
    <div className="auc">
      <div className="auc-top"><button className="auc-back" onClick={onExit}>✕ إنهاء</button><span>{g.played}/{g.total}</span></div>
      {scoreboard}
      {g.log && g.phase === 'pick' && <p className="auc-log">{g.log}</p>}

      {g.phase === 'pick' && (
        <>
          <p className="auc-hint">دور <b style={{ color: TEAM_COLORS[g.picker] }}>{g.names[g.picker]}</b> — اختاروا خانة</p>
          <div className="auc-board">
            {g.board.map((col, c) => (
              <div className="auc-col" key={c}>
                <div className="auc-cat">{col.cat}</div>
                {col.cells.map((x, r) => (
                  <button key={r} className={`auc-cell ${x.done !== null ? `done t${x.done}` : ''}`} disabled={x.done !== null} onClick={() => pick(c, r)}>
                    {x.done === null ? x.points : '✓'}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      {cell && g.phase !== 'pick' && (
        <div className="auc-q">
          <div className="auc-pill">{g.board[g.cell.c].cat} · {cell.points}</div>
          <h2 className="auc-prompt">اذكر أكبر عدد من: <b>{cell.item.prompt}</b></h2>

          {g.phase === 'bid' && (
            <>
              <p className="auc-hint">المزايدة الحالية: <b>{g.bid || '—'}</b>{g.bidder !== null && <> (<span style={{ color: TEAM_COLORS[g.bidder] }}>{g.names[g.bidder]}</span>)</>}</p>
              <p className="auc-hint">دور <b style={{ color: TEAM_COLORS[g.turn] }}>{g.names[g.turn]}</b>: «أقدر أذكر…»</p>
              <div className="auc-nums">
                {Array.from({ length: maxBid - g.bid }, (_, i) => g.bid + i + 1).slice(0, 14).map(n => (
                  <button key={n} className="auc-num" onClick={() => raise(n)}>{n}</button>
                ))}
              </div>
              <div className="auc-row">
                <button className="auc-chip" disabled={g.bid < 1} onClick={withdraw}>انسحب (يأخذها {g.bidder !== null ? g.names[g.bidder] : '—'})</button>
                <button className="auc-chip" disabled={!g.powers[g.turn].lock} onClick={lock}>🔒 قفل المزاد على {g.bid + 1}</button>
              </div>
            </>
          )}

          {g.phase === 'ready' && (
            <>
              <p className="auc-big"><span style={{ color: TEAM_COLORS[g.bidder] }}>{g.names[g.bidder]}</span> يلتزم بـ <b>{g.needed}</b></p>
              <p className="auc-hint">النقاط في الميزان: {(cell.points * g.mult).toLocaleString('en-US')} {g.mult === 2 && '(مضاعفة)'}</p>
              <div className="auc-row wrap">
                <button className="auc-chip" disabled={!g.powers[g.bidder].x2 || g.mult === 2} onClick={x2}>{g.names[g.bidder]}: 2× مضاعفة</button>
                <button className="auc-chip" disabled={!g.powers[g.bidder].minus2 || g.needed < 2} onClick={minus2}>{g.names[g.bidder]}: −2 تخفيف</button>
                <button className="auc-chip" disabled={!g.powers[other(g.bidder)].steal} onClick={steal}>{g.names[other(g.bidder)]}: 🏴‍☠️ اسرق المزاد</button>
              </div>
              <button className="auc-go" onClick={startTimer}>ابدأ الوقت ({timeLimit} ث)</button>
            </>
          )}

          {g.phase === 'play' && (
            <>
              <p className="auc-big">اذكروا <b>{g.needed}</b> قبل ما يخلص الوقت!</p>
              <Timer key={g.cell.c * 10 + g.cell.r} duration={timeLimit} running={timerRunning} onEnd={finishPlay} />
              <button className="auc-go" onClick={finishPlay}>خلّصنا</button>
            </>
          )}

          {g.phase === 'judge' && (
            <>
              <p className="auc-big">هل ذكر {g.names[g.bidder]} {g.needed} إجابات صحيحة؟</p>
              <button className="auc-chip" onClick={() => setShowAnswers(v => !v)}>{showAnswers ? 'إخفاء' : 'إظهار'} الإجابات المرجعية</button>
              {showAnswers && <p className="auc-answers">{cell.item.answers.join(' · ')}</p>}
              <div className="auc-row">
                <button className="auc-ok" onClick={() => judge(true)}>✅ نجح</button>
                <button className="auc-no" onClick={() => judge(false)}>❌ فشل</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
