// صور وكلمات — picture-rebus game. Modes: levels (solo), pass-the-device, TV/host (two teams),
// online room (everyone on their phone) and «بنك صوري» (your own puzzles, with your own photos).
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { PICTURES, isCorrect, makeTiles, letters, shuffle } from '../data/pictures';
import PHOTOS from '../data/photos.json';
import { play } from '../sound';
import Timer from '../components/Timer';
import PicturesRoom from '../rooms/PicturesRoom';
import { hasSeat } from '../rooms/useRoom';
import { inviteCode } from '../rooms/roomUtils';
import './PicturesPage.css';

const COLORS = ['#2f62e8', '#ea6a12', '#16a34a', '#9333ea', '#dc2626', '#0e7490'];
const TEAM_COLORS = ['#2f62e8', '#ea6a12'];
const LEVELS = [...PICTURES].sort((a, b) => a.level - b.level || (b.pics.length > 1) - (a.pics.length > 1) || a.id.localeCompare(b.id));

// ── tiny storage helpers (never throw) ──
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const BANK_KEY = 'gg-pic-bank';
const loadBank = () => { const b = load(BANK_KEY, []); return Array.isArray(b) ? b : []; };

function pickPuzzles(source, lang, n) {
  const base = source === 'mine' ? loadBank() : source === 'all' ? [...PICTURES, ...loadBank()] : PICTURES;
  const pool = base.filter(p => lang === 'mix' || p.lang === lang);
  const out = [];
  const byLevel = [1, 2, 3].map(l => shuffle(pool.filter(p => (p.level || 2) === l)));
  while (out.length < n && byLevel.some(l => l.length)) {
    const order = out.length < n * 0.4 ? [0, 1, 2] : out.length < n * 0.75 ? [1, 0, 2] : [2, 1, 0];
    out.push(byLevel[order.find(i => byLevel[i].length)].pop());
  }
  return out;
}

// ── Pictures row: each picture is a separate card ──
export function PicRow({ pics, big }) {
  return (
    <div className={`pic-clue ${big ? 'big' : ''}`} aria-label="الصور">
      {pics.map((c, i) => (
        <span key={i} className="pic-clue-wrap">
          <span className="pic-img"><Pic c={c} /></span>
          {i < pics.length - 1 && <span className="pic-plus">+</span>}
        </span>
      ))}
    </div>
  );
}

// Emoji → openly-licensed photo (data/photos.json, files in public/pics). People are never shown as photos.
const PHOTO_BASE = `${import.meta.env.BASE_URL}`;
const photosOn = () => { try { return localStorage.getItem('gg-pic-style') !== 'emoji'; } catch { return true; } };
function Pic({ c }) {
  if (typeof c === 'string' && c.startsWith('data:image/')) return <img src={c} alt="" />;
  const ph = PHOTOS[c];
  if (ph && photosOn()) return <img src={PHOTO_BASE + ph.f} alt="" loading="lazy" />;
  return c;
}

export function LangTag({ lang }) {
  return <span className="pic-lang">{lang === 'en' ? 'الكلمة بالإنجليزية' : 'الكلمة بالعربية'}</span>;
}

/** Answer slots grouped by word. `word` = letters entered so far, `reveal` shows the answer in red. */
export function Slots({ words, word, lang, reveal }) {
  const starts = words.map((_, i) => words.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <div className="pic-slots" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {words.map((len, wi) => {
        const start = starts[wi];
        return (
          <span key={wi} className="pic-word">
            {Array.from({ length: len }, (_, i) => {
              const ch = word[start + i];
              const shown = ch || (reveal ? reveal[start + i] : '');
              return <span key={i} className={`pic-slot ${ch ? 'full' : ''} ${!ch && reveal ? 'show' : ''}`}>{shown}</span>;
            })}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Letter tiles + typing. Calls onGuess(text) when the slots are full or the typed answer is sent.
 * `fixed` = letters already revealed by hints (locked at the start).
 */
export function AnswerPad({ words, tiles, lang, fixed = [], onGuess, disabled }) {
  const total = words.reduce((a, b) => a + b, 0);
  const [picked, setPicked] = useState([]);          // tile indices
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  // revealed letters occupy the first slots; reserve matching tiles for them
  const reserved = useMemo(() => {
    const used = new Set();
    for (const ch of fixed) {
      const i = tiles.findIndex((t, k) => t === ch && !used.has(k));
      if (i >= 0) used.add(i);
    }
    return used;
  }, [fixed, tiles]);
  const word = [...fixed, ...picked.map(i => tiles[i])];
  const fail = () => { setBad(true); play('wrong'); setTimeout(() => { setBad(false); setPicked([]); }, 450); };
  const submit = async t => { const ok = await onGuess(t); if (ok === false) fail(); };
  const tap = i => {
    if (disabled || picked.includes(i) || reserved.has(i) || word.length >= total) return;
    const next = [...picked, i];
    setPicked(next);
    if (fixed.length + next.length === total) submit([...fixed, ...next.map(k => tiles[k])].join(''));
  };
  return (
    <div className={bad ? 'shake' : ''}>
      <Slots words={words} word={word} lang={lang} />
      {typing ? (
        <form className="pic-type" onSubmit={e => { e.preventDefault(); if (text.trim()) { submit(text); setText(''); } }}>
          <input className="input-field" dir={lang === 'ar' ? 'rtl' : 'ltr'} autoFocus maxLength={60} value={text}
            placeholder="اكتب الإجابة" onChange={e => setText(e.target.value)} disabled={disabled} />
          <button className="pic-chip on" disabled={disabled || !text.trim()}>إرسال</button>
        </form>
      ) : (
        <div className="pic-tiles" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          {tiles.map((ch, i) => (
            <button key={i} className="pic-tile" disabled={disabled || picked.includes(i) || reserved.has(i)} onClick={() => tap(i)}>{ch}</button>
          ))}
        </div>
      )}
      <div className="pic-row">
        {!typing && <button className="pic-chip" onClick={() => setPicked(a => a.slice(0, -1))} disabled={disabled}>⌫ مسح</button>}
        <button className="pic-chip" onClick={() => { setTyping(t => !t); setPicked([]); }}>{typing ? '🔤 الحروف' : '⌨️ اكتب'}</button>
      </div>
    </div>
  );
}

const wordsOf = answer => answer.split(' ').map(w => w.length);

// ═════════════════════════════════════════════════════════════════════════════
export default function PicturesPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState(() => (inviteCode() || hasSeat('pictures') ? 'room' : null));
  const back = () => setMode(null);
  const [style, setStyle] = useState(() => (photosOn() ? 'photo' : 'emoji'));
  const [credits, setCredits] = useState(false);

  if (mode === 'room') return <PicturesRoom onExit={back} />;
  if (mode === 'levels') return <Levels onExit={back} />;
  if (mode === 'local') return <PassGame onExit={back} />;
  if (mode === 'tv') return <TvGame onExit={back} />;
  if (mode === 'bank') return <Bank onExit={back} />;

  const toggleStyle = () => {
    const v = style === 'photo' ? 'emoji' : 'photo';
    try { localStorage.setItem('gg-pic-style', v); } catch { /* ignore */ }
    setStyle(v);
  };
  if (credits) return <Credits onExit={() => setCredits(false)} />;
  const MODES = [
    ['levels', 'المراحل', `${LEVELS.length} مرحلة تتدرج من السهل للصعب — العب لحالك واجمع التلميحات`],
    ['tv', 'طور العرض', 'على شاشة كبيرة: فريقان، والمقدّم يحدد من جاوب صح'],
    ['room', 'غرفة أونلاين', 'الكل ضد الكل — كل واحد يحل من جواله والأسرع ياخذ نقاط أكثر'],
    ['local', 'جماعي على جهاز واحد', 'من ١ إلى ٦ لاعبين، تمرّرون الجهاز بالدور'],
    ['bank', 'بنك صوري', 'أضف ألغازك الخاصة بصورك أنت — وتلعبها في أي طور'],
  ];
  return (
    <div className="pic">
      <button className="pic-back" onClick={() => navigate('/')}>→ الرئيسية</button>
      <h1 className="pic-title">صور وكلمات</h1>
      <p className="pic-sub">في كل مرحلة تظهر عدة صور منفصلة — كل صورة تمثل كلمة أو جزءاً، واجمعها لتعرف الكلمة أو الجملة.</p>
      <div className="pic-example"><PicRow pics={['🌊', '🔴']} /><span className="pic-eq">= البحر الأحمر</span></div>
      <div className="pic-modes">
        {MODES.map(([k, t, d]) => (
          <button key={k} className={`pic-mode ${k === 'levels' ? 'primary' : ''}`} onClick={() => setMode(k)}>
            <b>{t}</b><span>{d}</span>
          </button>
        ))}
      </div>
      <div className="pic-row pic-foot">
        <button className="pic-chip" onClick={toggleStyle}>{style === 'photo' ? '🖼️ صور حقيقية' : '😀 إيموجي'} — تغيير</button>
        <button className="pic-chip" onClick={() => setCredits(true)}>مصادر الصور</button>
      </div>
    </div>
  );
}

function Credits({ onExit }) {
  const list = Object.entries(PHOTOS);
  return (
    <div className="pic">
      <button className="pic-back" onClick={onExit}>→ رجوع</button>
      <h1 className="pic-title">مصادر الصور</h1>
      <p className="pic-sub">الصور من ويكيميديا كومنز بتراخيص مفتوحة (CC0 / CC BY / CC BY-SA / ملكية عامة)، مصغّرة للعبة. الأشخاص يظهرون كإيموجي فقط.</p>
      <div className="pic-card pic-credits" dir="ltr">
        {list.map(([e, p]) => (
          <div key={e} className="pic-credit">
            <img src={PHOTO_BASE + p.f} alt="" loading="lazy" />
            <span><a href={p.u} target="_blank" rel="noopener noreferrer">{p.t}</a><br /><small>{p.a || 'Unknown author'} · {p.l}</small></span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Levels (solo campaign) ───────────────────────────────────────────────────
const FAST_SECS = 15;
function Levels({ onExit }) {
  const [done, setDone] = useState(() => { const v = load('gg-pic-done', []); return new Set(Array.isArray(v) ? v : []); });
  const [hints, setHints] = useState(() => { const v = load('gg-pic-hints', 5); return Number.isInteger(v) && v >= 0 ? v : 5; });
  const [cur, setCur] = useState(null);   // index in LEVELS
  const firstOpen = LEVELS.findIndex(p => !done.has(p.id));
  const markDone = id => setDone(d => { const n = new Set(d); n.add(id); save('gg-pic-done', [...n]); return n; });
  const spendHint = () => setHints(h => { const n = Math.max(0, h - 1); save('gg-pic-hints', n); return n; });
  const earnHint = () => setHints(h => { save('gg-pic-hints', h + 1); return h + 1; });

  if (cur !== null) {
    const p = LEVELS[cur];
    return (
      <SoloPuzzle key={p.id} p={p} index={cur} hints={hints} onSpend={spendHint}
        onSolved={secs => { markDone(p.id); if (secs <= FAST_SECS) earnHint(); }}
        onNext={() => setCur(cur + 1 < LEVELS.length ? cur + 1 : null)} onExit={() => setCur(null)} />
    );
  }
  return (
    <div className="pic">
      <button className="pic-back" onClick={onExit}>→ رجوع</button>
      <h1 className="pic-title">المراحل</h1>
      <p className="pic-sub">حلّيت {done.size} من {LEVELS.length} · رصيد التلميحات: <b>💡 {hints}</b> · حل المرحلة خلال {FAST_SECS} ثانية = تلميح مجاني</p>
      <div className="pic-row">
        {firstOpen >= 0 && <button className="pic-go" onClick={() => setCur(firstOpen)}>كمّل من المرحلة {firstOpen + 1}</button>}
        <button className="pic-chip" onClick={() => setCur(Math.floor(Math.random() * LEVELS.length))}>🎲 مرحلة عشوائية</button>
      </div>
      <div className="pic-levels">
        {LEVELS.map((p, i) => (
          <button key={p.id} className={`pic-lv ${done.has(p.id) ? 'done' : ''} l${p.level}`} onClick={() => setCur(i)}>{i + 1}</button>
        ))}
      </div>
    </div>
  );
}

function SoloPuzzle({ p, index, hints, onSpend, onSolved, onNext, onExit }) {
  const tiles = useMemo(() => makeTiles(p.answer).map(t => t.ch), [p]);
  const [revealed, setRevealed] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [solved, setSolved] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const t0 = useRef(0);
  useEffect(() => { t0.current = Date.now(); }, []);
  const flat = letters(p.answer);
  const guess = t => {
    if (!isCorrect(p, t)) return false;
    const secs = (Date.now() - t0.current) / 1000;
    setSolved(secs <= FAST_SECS ? 'fast' : true);
    play('correct');
    onSolved(secs);
    return true;
  };
  const takeHint = kind => {
    if (hints <= 0) return;
    if (kind === 'letter' && revealed < flat.length - 1) { setRevealed(r => r + 1); onSpend(); }
    if (kind === 'text' && p.hint && !showHint) { setShowHint(true); onSpend(); }
  };
  return (
    <div className="pic">
      <div className="pic-hud"><button className="pic-back" onClick={onExit}>→ المراحل</button><span>المرحلة {index + 1}</span><span>💡 {hints}</span></div>
      <PicRow pics={p.pics} />
      <LangTag lang={p.lang} />
      {showHint && <p className="pic-hint">تلميح: {p.hint}</p>}
      {solved || gaveUp ? (
        <div className="pic-result">
          <Slots words={wordsOf(p.answer)} word={solved ? flat : []} lang={p.lang} reveal={flat} />
          <p className={solved ? 'good' : 'bad'}>{solved ? (solved === 'fast' ? '⚡ أنهيت المرحلة بسرعة وربحت تلميحاً!' : '✅ صح!') : `الجواب: ${p.answer}`}</p>
          <button className="pic-go" onClick={onNext}>المرحلة التالية</button>
        </div>
      ) : (
        <>
          <AnswerPad key={revealed} words={wordsOf(p.answer)} tiles={tiles} lang={p.lang} fixed={flat.slice(0, revealed)} onGuess={guess} />
          <div className="pic-row">
            <button className="pic-chip" disabled={hints <= 0 || revealed >= flat.length - 1} onClick={() => takeHint('letter')}>🔡 كشف حرف</button>
            <button className="pic-chip" disabled={hints <= 0 || !p.hint || showHint} onClick={() => takeHint('text')}>💡 تلميح</button>
            <button className="pic-chip" onClick={() => setGaveUp(true)}>🏳️ استسلام</button>
          </div>
        </>
      )}
    </div>
  );
}

// ── Pass-the-device (1–6 players) ────────────────────────────────────────────
const ROUND_TIME = 40;
function SetupCommon({ lang, setLang, rounds, setRounds, source, setSource, roundOpts = [6, 10, 15] }) {
  const mine = loadBank().length;
  return (
    <>
      <h3>اللغة</h3>
      <div className="pic-row">
        {[['ar', 'عربي'], ['en', 'English'], ['mix', 'مختلط']].map(([k, t]) => (
          <button key={k} className={`pic-chip ${lang === k ? 'on' : ''}`} onClick={() => setLang(k)}>{t}</button>
        ))}
      </div>
      <h3>عدد الجولات</h3>
      <div className="pic-row">
        {roundOpts.map(n => <button key={n} className={`pic-chip ${rounds === n ? 'on' : ''}`} onClick={() => setRounds(n)}>{n}</button>)}
      </div>
      <h3>الألغاز</h3>
      <div className="pic-row">
        {[['base', 'الأساسية'], ['mine', `بنك صوري (${mine})`], ['all', 'الكل']].map(([k, t]) => (
          <button key={k} className={`pic-chip ${source === k ? 'on' : ''}`} disabled={k !== 'base' && !mine} onClick={() => setSource(k)}>{t}</button>
        ))}
      </div>
    </>
  );
}

function PassGame({ onExit }) {
  const [names, setNames] = useState(['', '']);
  const [lang, setLang] = useState('ar');
  const [rounds, setRounds] = useState(10);
  const [source, setSource] = useState('base');
  const [game, setGame] = useState(null);

  const start = () => {
    const players = names.map((n, i) => (n.trim() || `لاعب ${i + 1}`).slice(0, 20));
    const puzzles = pickPuzzles(source, lang, rounds);
    if (!puzzles.length) return;
    setGame({ players, scores: players.map(() => 0), puzzles, i: 0, done: false });
    play('start');
  };

  if (!game) {
    return (
      <div className="pic">
        <button className="pic-back" onClick={onExit}>→ رجوع</button>
        <h1 className="pic-title">جماعي على جهاز واحد</h1>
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
          <SetupCommon {...{ lang, setLang, rounds, setRounds, source, setSource }} />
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
          <button className="pic-chip" onClick={onExit}>رجوع</button>
        </div>
      </div>
    );
  }

  return <PassRound key={game.i} game={game} setGame={setGame} />;
}

function PassRound({ game, setGame }) {
  const p = game.puzzles[game.i];
  const turn = game.i % game.players.length;
  const tiles = useMemo(() => makeTiles(p.answer).map(t => t.ch), [p]);
  const flat = letters(p.answer);
  const [revealed, setRevealed] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(true);
  const t0 = useRef(0);
  useEffect(() => { t0.current = Date.now(); }, []);
  const hintsUsed = revealed + (showHint ? 1 : 0);

  const finish = useCallback(ok => {
    setRunning(false);
    setResult(ok ? 'ok' : 'fail');
    play(ok ? 'correct' : 'wrong');
    if (ok) {
      const left = Math.max(0, ROUND_TIME - (Date.now() - t0.current) / 1000);
      const pts = Math.max(20, 60 + Math.round(left) * 2 - hintsUsed * 25 + ((p.level || 2) - 1) * 20);
      setGame(g => ({ ...g, scores: g.scores.map((s, i) => (i === turn ? s + pts : s)) }));
    }
  }, [hintsUsed, p.level, turn, setGame]);
  const guess = t => { if (!isCorrect(p, t)) return false; finish(true); return true; };
  const next = () => setGame(g => (g.i + 1 >= g.puzzles.length ? { ...g, done: true } : { ...g, i: g.i + 1 }));

  return (
    <div className="pic">
      <div className="pic-hud">
        <span><span className="pic-dot" style={{ background: COLORS[turn] }} /> دور {game.players[turn]}</span>
        <span>{game.i + 1} / {game.puzzles.length}</span>
        <Timer duration={ROUND_TIME} running={running} onEnd={() => finish(false)} />
      </div>
      <PicRow pics={p.pics} />
      <LangTag lang={p.lang} />
      {showHint && <p className="pic-hint">تلميح: {p.hint}</p>}
      {result ? (
        <div className="pic-result">
          <Slots words={wordsOf(p.answer)} word={result === 'ok' ? flat : []} lang={p.lang} reveal={flat} />
          <p className={result === 'ok' ? 'good' : 'bad'}>{result === 'ok' ? '✅ صح!' : `⏰ الجواب: ${p.answer}`}</p>
          <button className="pic-go" onClick={next}>{game.i + 1 >= game.puzzles.length ? 'النتيجة' : 'التالي'}</button>
        </div>
      ) : (
        <>
          <AnswerPad key={revealed} words={wordsOf(p.answer)} tiles={tiles} lang={p.lang} fixed={flat.slice(0, revealed)} onGuess={guess} />
          <div className="pic-row">
            <button className="pic-chip" disabled={revealed >= 2 || revealed >= flat.length - 1} onClick={() => setRevealed(r => r + 1)}>🔡 كشف حرف (−25)</button>
            {p.hint && <button className="pic-chip" disabled={showHint} onClick={() => setShowHint(true)}>💡 تلميح (−25)</button>}
          </div>
        </>
      )}
      <div className="pic-score">
        {game.players.map((n, i) => <span key={i}><span className="pic-dot" style={{ background: COLORS[i] }} /> {n}: <b>{game.scores[i]}</b></span>)}
      </div>
    </div>
  );
}

// ── TV / host mode (two teams, host judges) ─────────────────────────────────
function TvGame({ onExit }) {
  const [teams, setTeams] = useState(['الفريق الأول', 'الفريق الثاني']);
  const [lang, setLang] = useState('ar');
  const [rounds, setRounds] = useState(10);
  const [source, setSource] = useState('base');
  const [secs, setSecs] = useState(30);
  const [g, setG] = useState(null);   // { puzzles, i, scores, phase: 'show'|'judge', revealed, hint }

  const start = () => {
    const puzzles = pickPuzzles(source, lang, rounds);
    if (!puzzles.length) return;
    setG({ puzzles, i: 0, scores: [0, 0], phase: 'show', revealed: 0, hint: false, over: false });
    play('start');
  };

  if (!g) {
    return (
      <div className="pic">
        <button className="pic-back" onClick={onExit}>→ رجوع</button>
        <h1 className="pic-title">طور العرض</h1>
        <p className="pic-sub">اعرضها على التلفزيون أو اللابتوب. الفرق تجاوب بصوت عالي، والمقدّم يضغط مين جاوب صح.</p>
        <div className="pic-card">
          <h3>الفريقان</h3>
          <div className="pic-row">
            {teams.map((t, i) => (
              <input key={i} className="input-field" style={{ borderColor: TEAM_COLORS[i] }} maxLength={20} value={t}
                onChange={e => setTeams(a => a.map((x, j) => (j === i ? e.target.value : x)))} />
            ))}
          </div>
          <SetupCommon {...{ lang, setLang, rounds, setRounds, source, setSource }} roundOpts={[10, 15, 20]} />
          <h3>وقت السؤال (ثواني)</h3>
          <div className="pic-row">
            {[20, 30, 45, 60].map(n => <button key={n} className={`pic-chip ${secs === n ? 'on' : ''}`} onClick={() => setSecs(n)}>{n}</button>)}
          </div>
          <button className="pic-go" onClick={start}>ابدأ العرض</button>
        </div>
      </div>
    );
  }

  const names = teams.map((t, i) => t.trim() || `الفريق ${i + 1}`);
  if (g.over) {
    const [a, b] = g.scores;
    return (
      <div className="pic pic-tv">
        <h1 className="pic-title">{a === b ? 'تعادل! كلا الفريقين كان رائعاً!' : `🏆 الفريق الفائز: ${names[a > b ? 0 : 1]}`}</h1>
        <TvScores names={names} scores={g.scores} />
        <button className="pic-go" onClick={() => setG(null)}>العب مرة ثانية</button>
      </div>
    );
  }

  const p = g.puzzles[g.i];
  const flat = letters(p.answer);
  const award = team => {
    const pts = 100 + ((p.level || 2) - 1) * 50;
    const scores = g.scores.map((s, i) => (i === team ? s + pts : s));
    play(team === null ? 'wrong' : 'correct');
    const last = g.i + 1 >= g.puzzles.length;
    setG({ ...g, scores, i: last ? g.i : g.i + 1, over: last, phase: 'show', revealed: 0, hint: false });
  };
  return (
    <div className="pic pic-tv">
      <div className="pic-hud">
        <span>{g.i + 1} / {g.puzzles.length}</span>
        {g.phase === 'show' && <Timer key={g.i} duration={secs} running onEnd={() => setG(s => ({ ...s, phase: 'judge' }))} />}
        <button className="pic-back" onClick={onExit}>✕ إنهاء</button>
      </div>
      <PicRow pics={p.pics} big />
      <LangTag lang={p.lang} />
      {g.hint && <p className="pic-hint">تلميح: {p.hint}</p>}
      <Slots words={wordsOf(p.answer)} word={g.phase === 'judge' ? flat : flat.slice(0, g.revealed)} lang={p.lang} />
      {g.phase === 'show' ? (
        <div className="pic-row">
          <button className="pic-chip" disabled={g.revealed >= flat.length - 1} onClick={() => setG({ ...g, revealed: g.revealed + 1 })}>🔡 كشف حرف</button>
          {p.hint && <button className="pic-chip" disabled={g.hint} onClick={() => setG({ ...g, hint: true })}>💡 عرض تلميح</button>}
          <button className="pic-go" onClick={() => setG({ ...g, phase: 'judge' })}>عرض الإجابة</button>
        </div>
      ) : (
        <>
          <h2 className="pic-q">من أجاب الإجابة الصحيحة؟</h2>
          <div className="pic-row">
            {names.map((n, i) => <button key={i} className="pic-team" style={{ '--tc': TEAM_COLORS[i] }} onClick={() => award(i)}>{n}</button>)}
            <button className="pic-chip" onClick={() => award(null)}>ولا أحد</button>
          </div>
        </>
      )}
      <TvScores names={names} scores={g.scores} />
    </div>
  );
}
function TvScores({ names, scores }) {
  return (
    <div className="pic-tvscores">
      {names.map((n, i) => <div key={i} className="pic-plate" style={{ '--tc': TEAM_COLORS[i] }}><b>{n}</b><span>{scores[i]}</span></div>)}
    </div>
  );
}

// ── My puzzle bank (stored on this device) ───────────────────────────────────
const MAX_PICS = 4;
/** Shrink an uploaded photo to ≤ 320 px JPEG so it fits in localStorage. */
function shrinkImage(file) {
  // read as a data: URL (the CSP allows data: images, not blob:)
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpe?g|webp|gif)$/.test(file.type) || file.size > 15 * 1024 * 1024) { reject(new Error('bad')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('bad'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 320 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => reject(new Error('bad'));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function Bank({ onExit }) {
  const [bank, setBank] = useState(loadBank);
  const [pics, setPics] = useState([]);
  const [emoji, setEmoji] = useState('');
  const [answer, setAnswer] = useState('');
  const [hint, setHint] = useState('');
  const [level, setLevel] = useState(2);
  const [msg, setMsg] = useState('');
  const fileRef = useRef(null);

  const persist = next => {
    if (!save(BANK_KEY, next)) { setMsg('مساحة الجهاز ممتلئة — احذف بعض الألغاز أو استخدم صوراً أقل'); return false; }
    setBank(next); return true;
  };
  const addEmoji = () => {
    const e = emoji.trim().slice(0, 16);
    if (e && pics.length < MAX_PICS) { setPics([...pics, e]); setEmoji(''); }
  };
  const addFile = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f || pics.length >= MAX_PICS) return;
    try { setPics([...pics, await shrinkImage(f)]); setMsg(''); } catch { setMsg('تعذّر قراءة الصورة'); }
  };
  const add = () => {
    const a = answer.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (pics.length < 1 || !a) { setMsg('أضف صورة واحدة على الأقل واكتب الإجابة'); return; }
    const p = { id: `my${Date.now()}`, pics, answer: a, lang: /[a-z]/i.test(a) && !/[؀-ۿ]/.test(a) ? 'en' : 'ar', level, ...(hint.trim() ? { hint: hint.trim().slice(0, 60) } : {}) };
    if (persist([...bank, p])) { setPics([]); setAnswer(''); setHint(''); setMsg('✔ أُضيف اللغز'); }
  };
  const remove = id => persist(bank.filter(p => p.id !== id));

  return (
    <div className="pic">
      <button className="pic-back" onClick={onExit}>→ رجوع</button>
      <h1 className="pic-title">بنك صوري</h1>
      <p className="pic-sub">ألغازك محفوظة على هذا الجهاز فقط. العبها من «طور العرض» أو «جماعي» واختر «بنك صوري».</p>
      <div className="pic-card">
        <h3>الصور ({pics.length}/{MAX_PICS}) — كل صورة تمثّل كلمة</h3>
        {pics.length > 0 && <PicRow pics={pics} />}
        <div className="pic-row">
          <input className="input-field" placeholder="إيموجي مثل 🐪" value={emoji} maxLength={16} onChange={e => setEmoji(e.target.value)} />
          <button className="pic-chip" disabled={pics.length >= MAX_PICS} onClick={addEmoji}>+ إيموجي</button>
          <button className="pic-chip" disabled={pics.length >= MAX_PICS} onClick={() => fileRef.current?.click()}>📷 صورة</button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={addFile} />
          {pics.length > 0 && <button className="pic-chip" onClick={() => setPics(pics.slice(0, -1))}>⌫</button>}
        </div>
        <h3>الإجابة</h3>
        <input className="input-field" maxLength={40} placeholder="الكلمة أو الجملة" value={answer} onChange={e => setAnswer(e.target.value)} />
        <h3>تلميح (اختياري)</h3>
        <input className="input-field" maxLength={60} placeholder="مثلاً: مثل مشهور" value={hint} onChange={e => setHint(e.target.value)} />
        <h3>الصعوبة</h3>
        <div className="pic-row">
          {[[1, 'سهل'], [2, 'متوسط'], [3, 'صعب']].map(([v, t]) => <button key={v} className={`pic-chip ${level === v ? 'on' : ''}`} onClick={() => setLevel(v)}>{t}</button>)}
        </div>
        {msg && <p className="pic-note">{msg}</p>}
        <button className="pic-go" onClick={add}>أضف اللغز</button>
      </div>
      {bank.length > 0 && (
        <div className="pic-card pic-banklist">
          <h3>ألغازي ({bank.length})</h3>
          {bank.map(p => (
            <div key={p.id} className="pic-bankrow">
              <PicRow pics={p.pics} />
              <span className="grow">{p.answer}</span>
              <button className="pic-chip" onClick={() => remove(p.id)}>حذف</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
