// Lenient matching of a typed answer (online حروف — no options are ever shown there).
// Ignores tashkeel, hamza forms, ة/ه, ى/ي, «ال», spaces and punctuation (normalizeAnswer from pictures.js),
// accepts the answer without its (…) part or a generic first word (سورة، مدينة، جبل…), any part of
// «أ / ب» or «أ أو ب», and small typos (1 letter in ≥ 4, 2 letters in ≥ 9).
const { normalizeAnswer } = require('./pictures');

const GENERIC = new Set(['سورة', 'مدينة', 'دولة', 'جبل', 'جبال', 'نهر', 'بحر', 'بحيرة', 'جزيرة', 'جزر', 'صحراء', 'وادي', 'مطار',
  'ملعب', 'نادي', 'قلعة', 'قصر', 'برج', 'مسجد', 'جامعة', 'شركة', 'الملك', 'الأمير', 'النبي', 'الصحابي', 'الشيخ', 'الإمام',
  'غزوة', 'معركة', 'كوكب', 'حرف', 'لغة', 'اللغة', 'عملة', 'فيلم', 'مسلسل', 'لعبة', 'منطقة', 'محافظة', 'حي', 'سوق', 'شجرة']);

function variants(answer) {
  const a = String(answer || '').trim();
  const out = new Set([a]);
  const noParen = a.replace(/\s*[(（][^)）]*[)）]\s*/g, ' ').trim();
  out.add(noParen);
  for (const m of a.match(/[(（][^)）]+[)）]/g) || []) out.add(m.slice(1, -1));
  for (const base of [a, noParen]) {
    for (const part of base.split(/\s*[/،,]\s*|\s+أو\s+/)) out.add(part);
    const words = base.split(/\s+/);
    if (words.length >= 2 && GENERIC.has(words[0])) out.add(words.slice(1).join(' '));
  }
  return [...out].map(normalizeAnswer).filter(v => v.length >= 2);
}

function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

function answerMatches(answer, guess) {
  const g = normalizeAnswer(guess);
  if (g.length < 2) return false;
  return variants(answer).some(v => {
    if (v === g) return true;
    const max = v.length >= 9 ? 2 : v.length >= 4 ? 1 : 0;
    return max > 0 && distance(v, g, max) <= max;
  });
}

module.exports = { answerMatches };
