// صور وكلمات — online «الكل ضد الكل». Renders server state only (see server/games/pictures.js).
import Timer from '../components/Timer';
import { useRoom } from './useRoom';
import { useCue } from '../sound';
import { RoomEntry, RoomCode, PlayerList, ConnectionBanner, RoomError } from './RoomKit';
import { timerProps, timerKey, isDisplay } from './roomUtils';
import { PicRow, LangTag, Slots, AnswerPad } from '../pages/PicturesPage';

const COLORS = ['#2f62e8', '#ea6a12', '#16a34a', '#9333ea', '#dc2626', '#0e7490', '#b7791f', '#db2777'];
const Logo = () => <h1 className="pic-title">صور وكلمات</h1>;

export default function PicturesRoom({ onExit }) {
  const room = useRoom('pictures');
  const s = room.state;
  useCue(s?.mine?.solved ? `${s.puzzle?.id}-ok` : null, 'correct');
  useCue(s?.phase === 'result' ? `${s.puzzle?.id}-r` : null, 'timeup');
  useCue(s?.phase === 'over' ? 'over' : null, 'win');

  if (!s) {
    return (
      <div className="pic rk-theme-pic">
        <RoomEntry room={room} logo={<Logo />} onExit={onExit} />
      </div>
    );
  }

  const tv = isDisplay(room.me);
  const players = s.players.filter(p => p.role !== 'display').map((p, i) => ({ ...p, score: s.scores[p.id] || 0, color: COLORS[i % COLORS.length] }));
  const byId = Object.fromEntries(players.map(p => [p.id, p]));
  const leave = async () => { await room.leave(); onExit(); };
  const ranking = [...players].sort((a, b) => b.score - a.score);

  if (s.phase === 'lobby') {
    const seg = (key, opts, fmt = x => x) => (
      <div className="pic-row">
        {opts.map(([v, t]) => <button key={v} className={`pic-chip ${s[key] === v ? 'on' : ''}`} onClick={() => room.act('settings', { [key === 'total' ? 'rounds' : key]: v })}>{fmt(t)}</button>)}
      </div>
    );
    return (
      <div className={`pic rk-theme-pic ${tv ? 'is-tv' : ''}`}>
        <ConnectionBanner room={room} />
        <div className="pic-card rk-lobby">
          <Logo />
          <RoomCode code={s.code} big={tv} />
          {s.isHost && (
            <>
              <h3>عدد الجولات</h3>{seg('total', [[5, 5], [10, 10], [15, 15]])}
              <h3>وقت الجولة (ثانية)</h3>{seg('seconds', [[30, 30], [45, 45], [60, 60]])}
              <h3>اللغة</h3>{seg('lang', [['ar', 'عربي'], ['en', 'English'], ['mix', 'مختلط']])}
            </>
          )}
          <PlayerList state={s} room={room} />
          {room.error && <div className="rk-error">{room.error}</div>}
          {s.isHost
            ? <button className="pic-go" disabled={!players.some(p => p.connected)} onClick={() => room.act('start')}>ابدأ ({s.total} جولات)</button>
            : <p className="rk-wait">بانتظار المضيف ليبدأ اللعبة…</p>}
          <button className="rk-link center" onClick={leave}>مغادرة الغرفة</button>
        </div>
      </div>
    );
  }

  const board = (
    <div className="pic-card pic-ranking">
      {ranking.map((p, k) => (
        <div className="pic-rank" key={p.id}>
          <b>{k + 1}</b><span className="pic-dot" style={{ background: p.color }} />
          <span className="grow">{p.name}{p.id === s.youId ? ' (أنت)' : ''}</span>
          {s.phase === 'round' && s.solved.includes(p.id) && <span className="pic-solved">✓ حلّها</span>}
          <b>{p.score}</b>
        </div>
      ))}
    </div>
  );

  if (s.phase === 'over') {
    return (
      <div className={`pic rk-theme-pic ${tv ? 'is-tv' : ''}`}>
        <ConnectionBanner room={room} />
        <h1 className="pic-title">🏆 {ranking[0]?.name || ''}</h1>
        {board}
        <div className="pic-row">
          <button className="pic-chip" onClick={leave}>مغادرة</button>
          {s.isHost ? <button className="pic-go" onClick={() => room.act('restart')}>جولة جديدة</button> : <p className="rk-wait">بانتظار المضيف…</p>}
        </div>
      </div>
    );
  }

  const pz = s.puzzle;
  const mine = s.mine || {};
  const tp = timerProps(s.timer);
  const guess = async text => {
    const res = await room.act('guess', { text });
    if (!res.ok) { room.setError(''); return false; }
    return true;
  };

  return (
    <div className={`pic rk-theme-pic ${tv ? 'is-tv pic-tv' : ''}`}>
      {tv && <span className="rk-tv-badge">شاشة العرض · {s.code}</span>}
      <ConnectionBanner room={room} />
      <RoomError room={room} />
      <div className="pic-hud">
        <span>الجولة {s.idx + 1} / {s.total}</span>
        <Timer key={timerKey(s.timer)} {...tp} />
        <span>حلّها {s.solved.length} / {players.filter(p => p.connected).length}</span>
      </div>
      {pz && <PicRow pics={pz.pics} big={tv} />}
      {pz && <LangTag lang={pz.lang} />}
      {mine.hint && <p className="pic-hint">تلميح: {mine.hint}</p>}

      {s.phase === 'result' && s.result && (
        <div className="pic-result">
          <Slots words={pz.words} word={[]} lang={pz.lang} reveal={[...s.result.answer.replace(/\s/g, '')]} />
          <p className="good">الجواب: {s.result.answer}</p>
          <p className="pic-note">{s.result.solvers.length ? s.result.solvers.map(x => `${byId[x.id]?.name || '؟'} +${x.points}`).join(' · ') : 'ما أحد حلّها'}</p>
          {s.isHost && <button className="pic-chip" onClick={() => room.act('next')}>التالي ←</button>}
        </div>
      )}

      {s.phase === 'round' && pz && !tv && (
        mine.solved ? (
          <div className="pic-result"><p className="good">✅ صح! +{mine.points}</p><p className="pic-note">انتظر الباقين…</p></div>
        ) : (
          <>
            <AnswerPad key={`${pz.id}-${mine.revealed.length}`} words={pz.words} tiles={pz.tiles} lang={pz.lang} fixed={mine.revealed} onGuess={guess} />
            <div className="pic-row">
              <button className="pic-chip" onClick={() => room.act('hint', { kind: 'letter' })}>🔡 كشف حرف (−20)</button>
              {pz.hasHint && <button className="pic-chip" disabled={!!mine.hint} onClick={() => room.act('hint', { kind: 'text' })}>💡 تلميح (−20)</button>}
            </div>
          </>
        )
      )}
      {s.phase === 'round' && tv && <Slots words={pz.words} word={[]} lang={pz.lang} />}
      {s.phase === 'round' && s.isHost && <button className="rk-link center" onClick={() => room.act('skip')}>إنهاء الجولة</button>}
      {board}
    </div>
  );
}
