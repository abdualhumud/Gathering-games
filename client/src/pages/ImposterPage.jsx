import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './PicturesPage.css';
import './ImposterPage.css';

const SETS = {
  'أكلات': ['كبسة', 'مندي', 'مطبق', 'جريش', 'سليق', 'حنيني', 'شاورما', 'برغر', 'مقلوبة', 'كنافة', 'فول', 'مظبي', 'سمبوسة', 'هريس'],
  'حيوانات': ['جمل', 'صقر', 'أسد', 'ذئب', 'غزال', 'حصان', 'قط', 'فيل', 'قرد', 'دلفين', 'نمر', 'ثعلب', 'بطريق', 'ضب'],
  'أماكن': ['مطار', 'مستشفى', 'مدرسة', 'سوق', 'مسجد', 'شاطئ', 'مزرعة', 'ملعب', 'مكتبة', 'فندق', 'بر', 'استراحة', 'مول', 'محطة بنزين'],
  'مهن': ['طبيب', 'طيار', 'معلم', 'سائق', 'نجار', 'شرطي', 'طباخ', 'مصور', 'مهندس', 'حلاق', 'محامي', 'مزارع', 'ممرض', 'بائع'],
  'أشياء': ['مفتاح', 'جوال', 'مظلة', 'ساعة', 'نظارة', 'كرسي', 'مروحة', 'مكنسة', 'سيارة', 'فنجان', 'سجادة', 'دلة', 'ثلاجة', 'مرآة'],
  'دول ومدن': ['الرياض', 'جدة', 'دبي', 'القاهرة', 'إسطنبول', 'باريس', 'لندن', 'طوكيو', 'مكة', 'الدمام', 'أبها', 'نيويورك', 'مراكش', 'عمّان'],
};
const COLORS = ['#2f62e8', '#ea6a12', '#16a34a', '#9333ea', '#dc2626', '#0e7490', '#b7791f', '#db2777'];
const rnd = n => Math.floor(Math.random() * n);

export default function ImposterPage() {
  const navigate = useNavigate();
  const [names, setNames] = useState(['', '', '']);
  const [cat, setCat] = useState('أكلات');
  const [g, setG] = useState(null); // {players, word, imposter, step, shown}

  const start = () => {
    const players = names.map((n, i) => (n.trim() || `لاعب ${i + 1}`).slice(0, 20));
    const list = SETS[cat];
    setG({ players, word: list[rnd(list.length)], imposter: rnd(players.length), first: rnd(players.length), step: 0, shown: false, end: false });
  };

  if (!g) {
    return (
      <div className="pic imp">
        <button className="pic-back" onClick={() => navigate('/')}>→ الرئيسية</button>
        <h1 className="pic-title">الدخيل</h1>
        <p className="pic-sub">الكل يعرف الكلمة إلا واحد. ناقشوا بذكاء — بدون ما تقولون الكلمة — وكشفوا الدخيل!</p>
        <div className="pic-card">
          <h3>اللاعبون (٣ – ٨)</h3>
          {names.map((n, i) => (
            <div className="pic-row" key={i}>
              <span className="pic-dot" style={{ background: COLORS[i] }} />
              <input className="input-field" maxLength={20} placeholder={`لاعب ${i + 1}`} value={n}
                onChange={e => setNames(a => a.map((x, j) => (j === i ? e.target.value : x)))} />
            </div>
          ))}
          <div className="pic-row">
            {names.length < 8 && <button className="pic-chip" onClick={() => setNames(a => [...a, ''])}>+ لاعب</button>}
            {names.length > 3 && <button className="pic-chip" onClick={() => setNames(a => a.slice(0, -1))}>− حذف</button>}
          </div>
          <h3>الفئة</h3>
          <div className="pic-row">
            {Object.keys(SETS).map(k => <button key={k} className={`pic-chip ${cat === k ? 'on' : ''}`} onClick={() => setCat(k)}>{k}</button>)}
          </div>
          <button className="pic-go" onClick={start}>ابدأ</button>
        </div>
      </div>
    );
  }

  const n = g.players.length;
  if (g.step < n) {
    const me = g.step;
    return (
      <div className="pic imp">
        <h1 className="pic-title">مرّروا الجوال</h1>
        <div className="pic-card imp-card" style={{ borderTop: `6px solid ${COLORS[me]}` }}>
          <h2>{g.players[me]}</h2>
          {!g.shown ? (
            <>
              <p className="pic-sub">تأكد أن الباقين ما يشوفون الشاشة، ثم اضغط.</p>
              <button className="pic-go" onClick={() => setG({ ...g, shown: true })}>اكشف دوري</button>
            </>
          ) : (
            <>
              <p className="imp-cat">الفئة: {cat}</p>
              <p className="imp-word">{me === g.imposter ? 'أنت الدخيل 🕵️' : g.word}</p>
              {me === g.imposter && <p className="pic-sub">ما تعرف الكلمة — اسمع الباقين وتصرّف كأنك تعرفها.</p>}
              <button className="pic-go" onClick={() => setG({ ...g, step: g.step + 1, shown: false })}>أخفِ ومرّر</button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="pic imp">
      <h1 className="pic-title">{g.end ? 'الكشف' : 'ناقشوا!'}</h1>
      <div className="pic-card imp-card">
        {!g.end ? (
          <>
            <p className="pic-sub">كل واحد يوصف الكلمة بجملة قصيرة بدون ما يقولها، بالدور. بعدها صوّتوا مين الدخيل.</p>
            <p className="imp-first">يبدأ: <b>{g.players[g.first]}</b></p>
            <button className="pic-go" onClick={() => setG({ ...g, end: true })}>كشف الدخيل</button>
          </>
        ) : (
          <>
            <p className="imp-cat">الدخيل كان</p>
            <p className="imp-word">{g.players[g.imposter]} 🕵️</p>
            <p className="pic-sub">الكلمة: <b>{g.word}</b></p>
            <button className="pic-go" onClick={start}>جولة جديدة</button>
            <button className="pic-chip" onClick={() => setG(null)}>تغيير اللاعبين</button>
          </>
        )}
      </div>
    </div>
  );
}
