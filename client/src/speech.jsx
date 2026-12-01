// 🔊 Text-to-speech for the «اسمع اللهجة / اسمع اللغة / لغة إنجليزية» questions.
// Uses the browser's built-in speechSynthesis — voices differ per device, so the
// button only appears when a matching voice exists, and the text is always shown.
import { useEffect, useState } from 'react';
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
  if (q.category === 'اسمع اللهجة' && phrase) return { text: phrase, lang: 'ar-SA' };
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

/** Question text with a 🔊 button when the question can be read aloud. */
export function QText({ q, className }) {
  const s = speakable(q);
  const ready = useVoiceReady(s && s.lang);
  const qid = q && q.id;
  useEffect(() => () => { if (hasSynth()) window.speechSynthesis.cancel(); }, [qid]);
  return (
    <>
      <p className={className}>{q?.text}</p>
      {s && ready && (
        <button type="button" className="speak-btn" onClick={() => speak(s.text, s.lang)} aria-label="استمع">
          🔊 استمع
        </button>
      )}
    </>
  );
}
