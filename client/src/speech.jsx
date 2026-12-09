// 🔊 Text-to-speech for the «اسمع اللهجة / اسمع اللغة / لغة إنجليزية» questions.
// Uses the browser's built-in speechSynthesis — voices differ per device, so the
// button only appears when a matching voice exists, and the text is always shown.
import { useEffect, useRef, useState } from 'react';
import { PicRow } from './components/PicRow';
import { isMuted } from './sound';

const LANG = {
  'اليابانية': 'ja-JP', 'الفرنسية': 'fr-FR', 'الإيطالية': 'it-IT', 'الإسبانية': 'es-ES',
  'الألمانية': 'de-DE', 'الكورية': 'ko-KR', 'الصينية': 'zh-CN', 'الروسية': 'ru-RU',
  'التركية': 'tr-TR', 'اليونانية': 'el-GR', 'الهولندية': 'nl-NL', 'الهندية': 'hi-IN',
  'السويدية': 'sv-SE', 'البرتغالية': 'pt-PT', 'الإندونيسية': 'id-ID', 'الفيتنامية': 'vi-VN',
  'العبرية': 'he-IL', 'التايلاندية': 'th-TH', 'الفارسية': 'fa-IR', 'السواحيلية': 'sw-KE',
  'الأردية': 'ur-PK',
};

const hasSynth = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

// guess the language from the script when the answer is unknown (online rooms)
function langFromScript(s) {
  if (/[぀-ヿ]/.test(s)) return 'ja-JP';
  if (/[가-힯]/.test(s)) return 'ko-KR';
  if (/[一-鿿]/.test(s)) return 'zh-CN';
  if (/[Ѐ-ӿ]/.test(s)) return 'ru-RU';
  if (/[Ͱ-Ͽ]/.test(s)) return 'el-GR';
  if (/[֐-׿]/.test(s)) return 'he-IL';
  if (/[฀-๿]/.test(s)) return 'th-TH';
  if (/[ऀ-ॿ]/.test(s)) return 'hi-IN';
  return null;
}

/** → { text, lang } or null when the question has nothing to read aloud. */
export function speakable(q) {
  if (!q || !q.text) return null;
  const phrase = (q.text.match(/«([^»]+)»/) || [])[1];
  if (q.category === 'اسمع اللغة' && phrase) {
    return { text: phrase, lang: (q.answer && LANG[q.answer.replace(/^ال/, 'ال')]) || langFromScript(phrase) };
  }
  // dialects are deliberately NOT read by TTS — a standard-Arabic voice would misrepresent them
  if (q.category === 'لغة إنجليزية' && phrase && /^[\x20-\x7e]+$/.test(phrase)) return { text: phrase, lang: 'en-US' };
  return null;
}

function voiceFor(lang) {
  const base = lang.slice(0, 2).toLowerCase();
  const voices = window.speechSynthesis.getVoices();
  return voices.find(v => v.lang.toLowerCase() === lang.toLowerCase())
    || voices.find(v => v.lang.toLowerCase().startsWith(base)) || null;
}

function useVoiceReady(lang) {
  const [ok, setOk] = useState(() => hasSynth() && !!lang && !!voiceFor(lang));
  useEffect(() => {
    if (!hasSynth() || !lang) return undefined;
    const check = () => setOk(!!voiceFor(lang));
    const t = setTimeout(check, 0);
    window.speechSynthesis.addEventListener?.('voiceschanged', check);
    return () => { clearTimeout(t); window.speechSynthesis.removeEventListener?.('voiceschanged', check); };
  }, [lang]);
  return ok && !!lang;
}

export function speak(text, lang) {
  if (!hasSynth() || isMuted()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = voiceFor(lang);
  if (v) u.voice = v;
  u.rate = 0.85;
  synth.speak(u);
}

// Pre-rendered clips (client/public/audio): «اسمع واعرف» questions carry the clip number in their text.
const AUDIO_BASE = `${import.meta.env.BASE_URL}audio/`;
function clipUrl(q) {
  const t = (q && q.text) || '';
  const l = t.match(/المقطع الصوتي رقم (\d+)/);
  if (l) return `${AUDIO_BASE}lang-${l[1]}.mp3`;
  const d = t.match(/مقطع اللهجة رقم (\d+)/);
  return d ? `${AUDIO_BASE}dialect-${d[1]}.mp3` : null;
}
const clipCache = new Map();
function clipExists(url) {
  if (!clipCache.has(url)) {
    clipCache.set(url, fetch(url, { method: 'HEAD' })
      .then(r => r.ok && /audio/.test(r.headers.get('content-type') || ''))
      .catch(() => false));
  }
  return clipCache.get(url);
}

function ClipPlayer({ url }) {
  const [ok, setOk] = useState(false);
  const [playing, setPlaying] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    let live = true;
    clipExists(url).then(v => { if (live) setOk(v); });
    return () => { live = false; ref.current?.pause(); };
  }, [url]);
  if (!ok) return null;
  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (playing) { a.pause(); a.currentTime = 0; setPlaying(false); return; }
    if (isMuted()) return;
    a.currentTime = 0;
    a.play().then(() => setPlaying(true)).catch(() => {});
  };
  return (
    <>
      <audio ref={ref} src={url} preload="auto" onEnded={() => setPlaying(false)} />
      <button type="button" className="speak-btn" onClick={toggle}>{playing ? '⏹ إيقاف' : '▶ شغّل المقطع'}</button>
    </>
  );
}

/** Question text with a 🔊 button when the question can be read aloud. */
export function QText({ q, className }) {
  const s = speakable(q);
  const ready = useVoiceReady(s && s.lang);
  const qid = q && q.id;
  useEffect(() => () => { if (hasSynth()) window.speechSynthesis.cancel(); }, [qid]);
  const clip = clipUrl(q);
  return (
    <>
      <p className={className}>{q?.text}</p>
      {Array.isArray(q?.pics) && q.pics.length > 0 && <div className="q-pics"><PicRow pics={q.pics} /></div>}
      {clip && <ClipPlayer key={clip} url={clip} />}
      {s && ready && (
        <button type="button" className="speak-btn" onClick={() => speak(s.text, s.lang)} aria-label="استمع">
          🔊 استمع
        </button>
      )}
    </>
  );
}
