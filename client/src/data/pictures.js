// Puzzle bank is generated from server/pictures.js (npm run build:questions) — edit it there.
import PICTURES from './pictures.json';

export { PICTURES };

/** Same rules as server/pictures.js normalizeAnswer — keep them in sync. */
export function normalizeAnswer(s) {
  return String(s || '').toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .split(/\s+/).map(w => w.replace(/^ال(?=..)/, '')).join('')
    .replace(/[^\p{L}\p{N}]/gu, '');
}
export const isCorrect = (p, guess) => [p.answer, ...(p.alts || [])].some(a => normalizeAnswer(a) === normalizeAnswer(guess));

const AR_DECOYS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');
const EN_DECOYS = 'abcdefghijklmnopqrstuvwxyz'.split('');
export const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
export const letters = ans => [...ans.replace(/\s/g, '')];
const isArabic = s => /[؀-ۿ]/.test(s);
/** Answer letters + a few decoys, shuffled. */
export function makeTiles(answer) {
  const need = letters(answer);
  const pool = (isArabic(answer) ? AR_DECOYS : EN_DECOYS).filter(c => !need.includes(c));
  const extra = shuffle(pool).slice(0, Math.max(3, Math.min(6, 14 - need.length)));
  return shuffle([...need, ...extra]).map((ch, i) => ({ id: i, ch }));
}
