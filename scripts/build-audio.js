// Builds the «اسمع واعرف» audio category:
//   • synthesises each language passage with espeak-ng → ffmpeg → client/public/audio/lang-N.mp3
//   • writes server/bank/44_listen.txt (language questions + dialect passages)
// Needs espeak-ng + ffmpeg installed.  Run:  node scripts/build-audio.js   then   npm run build:questions
// Dialect clips are NOT synthesised (no Arabic-dialect voice exists): record real ones as
// client/public/audio/dialect-N.mp3 (N = order in scripts/dialect-sources.js) and the ▶ button appears.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const langs = require('./audio-sources');
const dialects = require('./dialect-sources');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'client', 'public', 'audio');
fs.mkdirSync(outDir, { recursive: true });
const SPEED = { ja: 175, cmn: 150 };
const lines = ['# الفئة: اسمع واعرف'];

langs.forEach(([voice, name, level, wrong, text], i) => {
  const n = i + 1;
  const wav = path.join(outDir, `lang-${n}.wav`);
  execFileSync('espeak-ng', ['-v', voice, '-s', String(SPEED[voice] || 135), '-w', wav, text]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', '22050', '-b:a', '32k', path.join(outDir, `lang-${n}.mp3`)]);
  fs.unlinkSync(wav);
  lines.push(`${level}|🎧 المقطع الصوتي رقم ${n}: ما اللغة التي يتحدث بها؟|${name}|${wrong.join('|')}`);
});
dialects.forEach(([name, level, wrong, text], i) => {
  lines.push(`${level}|🎧 مقطع اللهجة رقم ${i + 1}: «${text}» — من أي لهجة هذا الكلام؟|${name}|${wrong.join('|')}`);
});
fs.writeFileSync(path.join(root, 'server', 'bank', '44_listen.txt'), lines.join('\n') + '\n');
console.log(`✔ ${langs.length} language clips, ${dialects.length} dialect passages`);
