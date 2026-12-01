import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { PICTURES } from '../data/pictures';
import { play } from '../sound';
import Timer from '../components/Timer';
import './PicturesPage.css';

const ROUND_TIME = 40;
const AR_DECOYS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');
const EN_DECOYS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const COLORS = ['#2f62e8', '#ea6a12', '#16a34a', '#9333ea', '#dc2626', '#0e7490'];

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const letters = ans => [...ans.replace(/\s/g, '')];

function makeTiles(p) {
  const need = letters(p.answer);
  const pool = (p.lang === 'ar' ? AR_DECOYS : EN_DECOYS).filter(c => !need.includes(c));
  const extra = shuffle(pool).slice(0, Math.max(3, Math.min(6, 14 - need.length)));
  return shuffle([...need, ...extra]).map((ch, i) => ({ id: i, ch }));
}

function pickPuzzles(lang, n) {
  const pool = PICTURES.filter(p => lang === 'mix' || p.lang === lang);
  const byLevel = l => shuffle(pool.filter(p => p.level === l));
  const [a, b, c] = [byLevel(1), byLevel(2), byLevel(3)];
  const out = [];
  while (out.length < n && (a.length || b.length || c.length)) {
    // easy → hard ramp
    const src = out.length < n * 0.4 ? [a, b, c] : out.length < n * 0.75 ? [b, a, c] : [c, b, a];
    const list = src.find(l => l.length);
    out.push(list.pop());
  }
  return out;
}

export default function PicturesPage() {
  const navigate = useNavigate();
  const [names, setNames] = useState(['', '']);
  const [lang, setLang] = useState('ar');
  const [rounds, setRounds] = useState(10);
  const [game, setGame] = useState(null);

  const start = () => {
    const players = names.map((n, i) => (n.trim() || `لاعب ${i + 1}`).slice(0, 20));
    setGame({ players, scores: players.map(() => 0), puzzles: pickPuzzles(lang, rounds), i: 0, done: false });
    play('start');
  };

  if (!game) {
    return (
      <div className="pic">
        <button className="pic-back" onClick={() => navigate('/')}>→ الرئيسية</button>
        <h1 className="pic-title">صور وكلمات</h1>
        <p className="pic-sub">شوف الصور، ورتّب الحروف وطلّع الكلمة. عربي أو إنجليزي.</p>
        <div className="pic-card">
          <h3>اللاعبون</h3>
          {names.map((n, i) => (
            <div className="pic-row" key={i}>
              <span className="pic-dot" style={{ background: COLORS[i] }} />
              <input className="input-field" maxLength={20} placeholder={`لاعب ${i + 1}`} value={n}
                onChange={e => setNames(a => a.map((x, j) => (j === i ? e.target.value : x)))} />
            </div>
          ))}
          <div className="pic-row">
            {names.length < 6 && <button className="pic-chip" onClick={() => setNames(a => [...a, ''])}>+ لاعب</button>}
            {names.length > 1 && <button className="pic-chip" onClick={() => setNames(a => a.slice(0, -1))}>− حذف</button>}
          </div>
          <h3>اللغة</h3>
          <div className="pic-row">
            {[['ar', 'عربي'], ['en', 'English'], ['mix', 'مختلط']].map(([k, t]) => (
              <button key={k} className={`pic-chip ${lang === k ? 'on' : ''}`} onClick={() => setLang(k)}>{t}</button>
            ))}
          </div>
          <h3>عدد الجولات</h3>
          <div className="pic-row">
            {[6, 10, 15].map(n => (
              <button key={n} className={`pic-chip ${rounds === n ? 'on' : ''}`} onClick={() => setRounds(n)}>{n}</button>
            ))}
          </div>
          <button className="pic-go" onClick={start}>ابدأ</button>
        </div>
      </div>
    );
  }

  if (game.done) {
    const rank = game.players.map((n, i) => ({ n, i, s: game.scores[i] })).sort((a, b) => b.s - a.s);
    return (
      <div className="pic">
        <h1 className="pic-title">النتيجة</h1>
        <div className="pic-card">
          {rank.map((r, k) => (
            <div className="pic-rank" key={r.i}>
              <b>{k + 1}</b><span className="pic-dot" style={{ background: COLORS[r.i] }} />
              <span className="grow">{r.n}</span><b>{r.s}</b>
            </div>
          ))}
          <button className="pic-go" onClick={() => setGame(null)}>لعب مرة أخرى</button>
          <button className="pic-chip" onClick={() => navigate('/')}>الرئيسية</button>
        </div>
      </div>
    );
  }

  return <Round key={game.i} game={game} setGame={setGame} />;
}

function Round({ game, setGame }) {
  const p = game.puzzles[game.i];
  const turn = game.i % game.players.length;
  const tiles = useMemo(() => makeTiles(p), [p]);
  const target = letters(p.answer);
  const [picked, setPicked] = useState([]);   // tile ids in order
  const [hints, setHints] = useState(0);
  const [result, setResult] = useState(null); // 'ok' | 'fail'
  const [running, setRunning] = useState(true);
  const left = useRef(ROUND_TIME);

  const finish = useCallback((ok, secs) => {
    setRunning(false);
    setResult(ok ? 'ok' : 'fail');
    play(ok ? 'correct' : 'wrong');
    if (ok) {
      const pts = Math.max(20, 60 + Math.round(secs) * 2 - hints * 25 + (p.level - 1) * 20);
      setGame(g => ({ ...g, scores: g.scores.map((s, i) => (i === turn ? s + pts : s)) }));
    }
  }, [hints, p.level, turn, setGame]);

  useEffect(() => { // tick the remaining seconds for scoring
    if (!running) return undefined;
    const t = setInterval(() => { left.current = Math.max(0, left.current - 1); }, 1000);
    return () => clearInterval(t);
  }, [running]);

  const word = picked.map(id => tiles.find(t => t.id === id).ch);
  const tap = id => {
    if (result || picked.includes(id) || picked.length >= target.length) return;
    const next = [...picked, id];
    setPicked(next);
    if (next.length === target.length) {
      const guess = next.map(x => tiles.find(t => t.id === x).ch).join('');
      if (guess === target.join('')) finish(true, left.current);
      else { play('wrong'); setTimeout(() => setPicked([]), 500); }
    }
  };
  const hint = () => {
    if (result || hints >= 2) return;
    // reveal next correct letter: keep the correct prefix, then add the right tile
    const good = word.filter((c, i) => c === target[i]).length === word.length ? picked : [];
    const used = new Set(good);
    const ch = target[good.length];
    const t = tiles.find(x => x.ch === ch && !used.has(x.id));
    if (t) { setPicked([...good, t.id]); setHints(h => h + 1); }
  };
  const next = () => setGame(g => (g.i + 1 >= g.puzzles.length ? { ...g, done: true } : { ...g, i: g.i + 1 }));

  return (
    <div className="pic">
      <div className="pic-hud">
        <span><span className="pic-dot" style={{ background: COLORS[turn] }} /> دور {game.players[turn]}</span>
        <span>{game.i + 1} / {game.puzzles.length}</span>
        <Timer duration={ROUND_TIME} running={running} onEnd={() => finish(false, 0)} />
      </div>
      <div className="pic-clue" aria-label="الصور">
        {p.clue.split(' ').map((c, i, a) => (
          <span key={i} className="pic-clue-wrap">
            <span className="pic-img">{c}</span>{i < a.length - 1 && <span className="pic-plus">+</span>}
          </span>
        ))}
      </div>
      <div className="pic-slots" dir={p.lang === 'ar' ? 'rtl' : 'ltr'}>
        {p.answer.split(' ').map((w, wi, ws) => {
          const off = ws.slice(0, wi).reduce((n, x) => n + x.length, 0);
          return (
            <span key={wi} className="pic-word">
              {[...w].map((c, i) => (
                <span key={i} className={`pic-slot ${word[off + i] ? 'full' : ''} ${result === 'fail' ? 'show' : ''}`}>
                  {word[off + i] || (result === 'fail' ? c : '')}
                </span>
              ))}
            </span>
          );
        })}
      </div>
      {p.multi && <p className="pic-note">كل صورة تمثّل كلمة — اجمعوها لتكوّن الكلمة أو الجملة</p>}
      {result ? (
        <div className="pic-result">
          <p className={result === 'ok' ? 'good' : 'bad'}>{result === 'ok' ? '✅ صح!' : `⏰ الجواب: ${p.answer}`}</p>
          <button className="pic-go" onClick={next}>{game.i + 1 >= game.puzzles.length ? 'النتيجة' : 'التالي'}</button>
        </div>
      ) : (
        <>
          <div className="pic-tiles" dir={p.lang === 'ar' ? 'rtl' : 'ltr'}>
            {tiles.map(t => (
              <button key={t.id} className="pic-tile" disabled={picked.includes(t.id)} onClick={() => tap(t.id)}>{t.ch}</button>
            ))}
          </div>
          <div className="pic-row">
            <button className="pic-chip" onClick={() => setPicked(a => a.slice(0, -1))}>⌫ مسح</button>
            <button className="pic-chip" onClick={hint} disabled={hints >= 2}>💡 تلميح ({2 - hints})</button>
          </div>
        </>
      )}
      <div className="pic-score">
        {game.players.map((n, i) => <span key={i}><span className="pic-dot" style={{ background: COLORS[i] }} /> {n}: <b>{game.scores[i]}</b></span>)}
      </div>
    </div>
  );
}
