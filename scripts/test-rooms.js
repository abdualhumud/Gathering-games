// End-to-end test of the online rooms: real Socket.IO clients against the real
// server, with timers shrunk (GG_TIME_SCALE). Run: npm run test:rooms
process.env.GG_TIME_SCALE = process.env.GG_TIME_SCALE || '0.02';
process.env.GG_RATE_MAX = '100';
process.env.GG_MAX_CREATES_PER_IP = process.env.GG_MAX_CREATES_PER_IP || '30';
const assert = require('assert');
const { io: connect } = require('socket.io-client');
const { server, rooms } = require('../server/index.js');
const { questions } = require('../server/questions.js');

const byText = new Map(questions.map(q => [q.text, q]));
const byId = new Map(questions.map(q => [q.id, q]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client(url) {
  const s = connect(url, { transports: ['websocket'], forceNew: true });
  s.state = null;
  s.history = [];
  s.on('room:state', st => { s.state = st; s.history.push(st); });
  s.req = (evt, data) => new Promise(res => s.emit(evt, data, res));
  s.act = (type, data = {}) => s.req('room:action', { type, ...data });
  s.until = async (pred, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (s.state && pred(s.state)) return s.state; await sleep(5); }
    throw new Error(`timeout waiting; last phase=${s.state && s.state.phase}`);
  };
  return s;
}
// by id: picture questions share the same text
const answerIndex = q => q.options.indexOf((byId.get(q.id) || byText.get(q.text)).answer);

async function testAsbiqhum(url) {
  const a = client(url), b = client(url), c = client(url);
  const created = await a.req('room:create', { game: 'asbiqhum', name: 'سارة' });
  assert(created.ok && created.code.length === 5, 'create');
  for (const [s, n] of [[b, 'خالد'], [c, 'سارة']]) {
    const r = await s.req('room:join', { game: 'asbiqhum', code: created.code.toLowerCase(), name: n });
    assert(r.ok, 'join ' + JSON.stringify(r));
  }
  await a.until(st => st.players.length === 3);
  assert.deepStrictEqual(a.state.players.map(p => p.name), ['سارة', 'خالد', 'سارة 2'], 'duplicate names get a suffix');
  assert.strictEqual((await b.act('start')).ok, false, 'only host can start');
  assert((await a.act('settings', { questions: 5 })).ok);
  assert((await a.act('start')).ok);
  for (let i = 0; i < 5; i++) {
    const st = await a.until(s => s.phase === 'question' && s.qIndex === i && !s.locked.length);
    assert(!('answer' in st.question), 'answer must not leak');
    const q = st.question;
    if (i === 1) {               // wrong then the others can still buzz
      await b.act('buzz');
      await b.until(s => s.phase === 'buzzed');
      const wrong = (answerIndex(q) + 1) % 4;
      await b.act('answer', { index: wrong });
      await a.until(s => s.phase === 'question' && s.locked.length === 1);
      assert.strictEqual((await b.act('buzz')).ok, false, 'locked player cannot buzz again');
    }
    if (i === 3) { await a.until(s => s.phase === 'result' && s.result.kind === 'timeout', 4000); continue; }
    await a.act('buzz');
    assert.strictEqual(a.state.phase === 'buzzed' || (await a.until(s => s.phase === 'buzzed')), true && true);
    await c.act('buzz');                      // second buzz is ignored
    assert.strictEqual((await c.act('answer', { index: 0 })).ok, false, 'non-buzzer cannot answer');
    await a.act('answer', { index: answerIndex(q) });
    const r = await a.until(s => s.phase === 'result' || s.phase === 'over');
    if (r.phase === 'result') assert.strictEqual(r.result.kind, 'correct');
  }
  const over = await a.until(s => s.phase === 'over');
  assert(over.scores[over.youId] > 0, 'host scored');
  assert((await a.act('restart')).ok);
  await b.until(s => s.phase === 'lobby');
  [a, b, c].forEach(s => s.close());
  console.log('✓ asbiqhum: join, names, buzz lockout, steal-buzz, timeout, game over, restart');
}

async function testMoney(url) {
  const a = client(url), b = client(url);
  const cr = await a.req('room:create', { game: 'money', name: 'أحمد', team: 'A' });
  const jr = await b.req('room:join', { game: 'money', code: cr.code, name: 'منى', team: 'B' });
  assert(cr.ok && jr.ok);
  assert.strictEqual((await a.act('start')).ok, false, 'needs 6 categories');
  await a.act('settings', { random: true, teamNames: { A: 'الصقور', B: 'النمور' } });
  assert.strictEqual(a.state.categories.length, 6);
  assert((await a.act('start')).ok);
  let st = await a.until(s => s.phase === 'pick');
  assert.strictEqual(st.board.length, 6);
  assert.strictEqual(st.board[0].cells.length, 6);
  const players = { A: a, B: b };
  let n = 0;
  while (true) {
    st = await a.until(s => s.phase === 'pick' || s.phase === 'over');
    if (st.phase === 'over') break;
    const turn = st.currentTurn;
    assert.strictEqual(turn, n % 2 === 0 ? 'A' : 'B', 'turns alternate every cell (no streaks)');
    const picker = players[turn], opp = players[turn === 'A' ? 'B' : 'A'];
    let col = -1, row = -1;
    st.board.some((c, ci) => c.cells.some((x, ri) => !x.answered && ((col = ci), (row = ri), true)));
    assert.strictEqual((await opp.act('pick', { col, row })).ok, false, 'wrong team cannot pick');
    assert((await picker.act('pick', { col, row })).ok);
    const q = (await picker.until(s => s.phase === 'question')).question;
    assert(!('answer' in q), 'answer must not leak');
    const right = answerIndex(q);
    if (n === 0) {                       // powers: double + block
      assert((await picker.act('power', { power: 'double' })).ok);
      assert((await picker.act('power', { power: 'block' })).ok);
      assert.strictEqual(picker.state.teams[turn === 'A' ? 'B' : 'A'].powers.length, 4, 'block removed one');
      await picker.act('answer', { index: right });
      const r = await picker.until(s => s.phase === 'result');
      assert.strictEqual(r.result.points, st.board[col].cells[row].points * 2, 'double points');
    } else if (n % 4 === 1) {            // wrong → steal → correct
      const pa = await picker.act('answer', { index: (right + 1) % 4 }); assert(pa.ok, 'picker wrong answer ' + JSON.stringify(pa) + n);
      await opp.until(s => s.phase === 'steal');
      const struck = await opp.act('answer', { index: (right + 1) % 4 });
      assert.strictEqual(struck.ok, false, 'struck option ' + JSON.stringify({ struck, right, w: opp.state.wrongOpts, ph: opp.state.phase, at: opp.state.activeTeam, turn }));
      await opp.act('answer', { index: right });
      const r = await opp.until(s => s.phase === 'result');
      assert.strictEqual(r.result.winner, turn === 'A' ? 'B' : 'A');
    } else if (n === 2 && picker.state.teams[turn].powers.includes('two')) {   // two answers (unless blocked at n=0)
      assert((await picker.act('power', { power: 'two' })).ok);
      await picker.act('answer', { index: (right + 1) % 4 });
      await sleep(30);
      assert.strictEqual(picker.state.phase, 'question', 'second try, no steal');
      await picker.act('answer', { index: right });
    } else if (n === 3) {                // timeout twice → nobody
      const r = await a.until(s => s.phase === 'result', 6000);
      assert.strictEqual(r.result.winner, null);
    } else {
      await picker.act('answer', { index: right });
    }
    n++;
  }
  assert.strictEqual(n, 36, '36 cells');
  [a, b].forEach(s => s.close());
  console.log('✓ money: teams, categories, 36 cells, powers, steal, two answers, timeout, game over');
}

async function testHuroof(url) {
  const a = client(url), b = client(url);
  const cr = await a.req('room:create', { game: 'huroof', name: 'نورة', team: 0 });
  await b.req('room:join', { game: 'huroof', code: cr.code, name: 'فهد', team: 1 });
  assert((await a.act('start')).ok);
  let st = await a.until(s => s.phase === 'buzzing');
  assert.strictEqual(st.activeIdx, 12, 'centre first');
  assert.strictEqual(byText.get(st.question.text).letter, st.grid[12].letter, 'answer starts with the hex letter');
  // team 0 takes the middle row → path left↔right
  const row = [10, 11, 12, 13, 14];
  for (let k = 0; ; k++) {
    st = await a.until(s => s.phase === 'buzzing' || s.phase === 'over');
    if (st.phase === 'over') break;
    if (k === 1) {                     // team 1 buzzes, wrong; team 0 steals
      await b.act('buzz');
      await b.until(s => s.phase === 'answering');
      assert(!('options' in b.state.question), 'حروف never sends options');
      const right = byId.get(b.state.question.id).answer;
      a.history = [];
      assert.strictEqual((await b.act('answer', { index: 0 })).ok, false, 'an option index is not an answer');
      await b.act('answer', { text: 'إجابة خاطئة تماما' });
      await a.until(s => s.phase === 'answering' && s.isSteal && s.answering === 0);
      const answerText = byId.get(a.state.question.id).answer;
      const gap = a.history.filter(s => s.phase === 'result');
      assert(gap.length && gap.every(s => s.result.stealNext && !('answer' in s.result) && !('answer' in s.question)),
        'answer hidden while the other team can still steal');
      assert(!a.history.some(s => JSON.stringify(s.result || {}).includes(answerText)), 'no answer text before the steal');
      await a.act('answer', { text: right });
      const ok = await a.until(s => s.phase === 'result' || s.phase === 'select' || s.phase === 'over');
      assert(ok.phase !== 'result' || ok.result.correct, 'typed exact answer is correct');
    } else {
      await a.act('buzz');
      await a.until(s => s.phase === 'answering');
      // lenient: no «ال», no hamza, typo-free
      const ans = byId.get(a.state.question.id).answer.replace(/^ال/, '').replace(/[أإآ]/g, 'ا');
      await a.act('answer', { text: ans });
    }
    st = await a.until(s => s.phase === 'select' || s.phase === 'over');
    if (st.phase === 'over') break;
    assert.strictEqual((await b.act('select', { index: row.find(i => !st.grid[i].owner && st.grid[i].owner !== 0) })).ok, false, 'other team cannot pick');
    const next = row.find(i => st.grid[i].owner === null);
    assert((await a.act('select', { index: next })).ok);
  }
  assert.strictEqual(st.winInfo.team, 0);
  assert(st.winInfo.path.length >= 5);
  [a, b].forEach(s => s.close());
  console.log('✓ huroof: centre start, letter match, buzz, steal, select rights, path win');
}

async function testPictures(url) {
  const { PICTURES } = require('../server/pictures.js');
  const byId = new Map(PICTURES.map(p => [p.id, p]));
  const a = client(url), b = client(url);
  const created = await a.req('room:create', { game: 'pictures', name: 'منى' });
  assert(created.ok, 'create pictures');
  assert((await b.req('room:join', { game: 'pictures', code: created.code, name: 'علي' })).ok);
  assert((await a.act('settings', { rounds: 5, seconds: 30, lang: 'ar' })).ok);
  assert((await a.act('start')).ok);
  // round 1: a solves after a wrong guess and a hint, b solves second → round ends early
  let st = await a.until(s => s.phase === 'round' && s.idx === 0);
  assert(!JSON.stringify(st).includes(byId.get(st.puzzle.id).answer.replace(/\s/g, '') + '"'), 'answer must not leak as a string');
  assert(!('answer' in st.puzzle), 'no answer field');
  const p0 = byId.get(st.puzzle.id);
  assert.strictEqual(p0.lang, 'ar', 'lang setting respected');
  assert.strictEqual(st.puzzle.tiles.length >= p0.answer.replace(/\s/g, '').length, true, 'tiles contain the letters');
  assert.strictEqual((await a.act('guess', { text: 'خطأ خطأ' })).ok, false, 'wrong guess rejected');
  assert((await a.act('hint', { kind: 'letter' })).ok, 'letter hint');
  st = await a.until(s => s.mine && s.mine.revealed.length === 1);
  assert.strictEqual(st.mine.revealed[0], [...p0.answer.replace(/\s/g, '')][0], 'first letter revealed');
  assert.strictEqual(b.state.mine.revealed.length, 0, 'hints are per player');
  assert((await a.act('guess', { text: p0.answer })).ok, 'correct guess');
  st = await a.until(s => s.mine && s.mine.solved);
  assert(st.mine.points >= 10 && st.mine.points <= 100, 'first solver points incl. hint penalty ' + st.mine.points);
  assert((await b.act('guess', { text: '  ' + p0.answer.replace(/^ال/, '') + '!' })).ok, 'lenient match');
  st = await a.until(s => s.phase === 'result');
  assert.strictEqual(st.result.answer, p0.answer, 'answer shown after round');
  assert.strictEqual(st.result.solvers.length, 2);
  // round 2 times out
  st = await a.until(s => s.phase === 'round' && s.idx === 1);
  assert.strictEqual((await b.act('guess', { text: 'x'.repeat(61) })).ok, false, 'too long guess rejected');
  st = await a.until(s => s.phase === 'result' && s.idx === 1, 6000);
  assert.strictEqual(st.result.solvers.length, 0);
  for (const s of [a, b]) s.disconnect();
  console.log('✓ pictures: per-player hints, lenient answers, speed points, no answer leak, timeout');
}

async function testRobustness(url) {
  const a = client(url), b = client(url);
  // garbage never crashes the server
  for (const bad of [null, 5, 'x', { game: 'nope' }, { game: 'money', code: 42 }, { game: 'money', name: '' }]) {
    const r1 = await a.req('room:join', bad); assert.strictEqual(r1.ok, false);
    const r2 = await a.req('room:create', bad); assert.strictEqual(r2.ok, false);
  }
  assert.strictEqual((await a.act('start')).ok, false, 'no room');
  assert.strictEqual((await a.req('room:join', { game: 'money', code: 'ZZZZZ', name: 'x' })).ok, false);
  // rejoin after a dropped connection keeps the seat
  const cr = await a.req('room:create', { game: 'asbiqhum', name: 'مضيف' });
  const jr = await b.req('room:join', { game: 'asbiqhum', code: cr.code, name: 'ضيف' });
  await a.act('start').then(r => assert.strictEqual(r.ok, true));
  b.disconnect();
  await a.until(s => s.players.find(p => p.id === jr.playerId && !p.connected));
  const b2 = client(url);
  const rj = await b2.req('room:rejoin', { game: 'asbiqhum', code: cr.code, token: jr.token });
  assert(rj.ok && rj.playerId === jr.playerId, 'same seat');
  await b2.until(s => s.phase === 'question' || s.phase === 'buzzed' || s.phase === 'result');
  assert.strictEqual((await b2.req('room:rejoin', { game: 'asbiqhum', code: cr.code, token: 'forged' })).ok, false);
  assert.strictEqual((await b2.req('room:rejoin', { game: 'asbiqhum', code: cr.code, token: jr.token.slice(0, -1) })).ok, false, 'near-miss token');
  assert.strictEqual((await b2.req('room:rejoin', { game: 'asbiqhum', code: cr.code, token: 'x'.repeat(5000) })).ok, false, 'huge token');
  assert.strictEqual((await b2.req('room:rejoin', { game: 'asbiqhum', code: { toUpperCase: 1 }, token: [] })).ok, false, 'bad types');
  assert.strictEqual((await b2.act('__proto__', { constructor: { prototype: { polluted: 1 } } })).ok, false, 'unknown action');
  assert.strictEqual(({}).polluted, undefined, 'no prototype pollution');
  { // a socket that re-joins a seat in another room leaves its current seat (no ghost "connected" seat)
    const x = client(url), y = client(url), z = client(url);
    const roomA = await x.req('room:create', { game: 'pictures', name: 'زائر' });
    assert((await y.req('room:join', { game: 'pictures', code: roomA.code, name: 'ضيف' })).ok);
    const roomB = await z.req('room:create', { game: 'pictures', name: 'آخر' });
    z.disconnect();
    assert((await x.req('room:rejoin', { game: 'pictures', code: roomB.code, token: roomB.token })).ok);
    const a = rooms.get(roomA.code);
    assert(!a.players.has(roomA.playerId) || !a.players.get(roomA.playerId).connected, 'old seat released');
    assert.strictEqual(rooms.ofSocket(x.id).room.code, roomB.code);
    x.close(); y.close();
  }
  // bad indices
  await b2.act('buzz');
  assert.strictEqual((await b2.act('answer', { index: 99 })).ok, false);
  // spam is rate limited, not fatal
  const spam = await Promise.all(Array.from({ length: 150 }, () => b2.act('buzz')));
  assert(spam.some(r => r.error && r.error.includes('تمهّل')), 'rate limit');
  [a, b2].forEach(s => s.close());
  console.log('✓ robustness: bad payloads, unknown rooms, rejoin by token, forged token, rate limit');
}

async function testDisplayAndCaptain(url) {
  // TV display hosts an Asbiqhum room without playing
  const tv = client(url), a = client(url), b = client(url);
  const cr = await tv.req('room:create', { game: 'asbiqhum', display: true });
  assert(cr.ok, 'display create without a name');
  await a.req('room:join', { game: 'asbiqhum', code: cr.code, name: 'سارة' });
  assert.strictEqual((await tv.act('start')).ok, false, 'display alone + 1 player is not enough');
  await b.req('room:join', { game: 'asbiqhum', code: cr.code, name: 'خالد' });
  await tv.until(s => s.players.length === 3);
  const me = tv.state.players.find(p => p.id === tv.state.youId);
  assert.strictEqual(me.role, 'display');
  assert(tv.state.isHost, 'display is the host');
  assert(!(tv.state.youId in tv.state.scores), 'display has no score');
  assert((await tv.act('start')).ok, 'display starts with 2 real players');
  await tv.until(s => s.phase === 'question');
  assert.strictEqual((await tv.act('buzz')).ok, false, 'display cannot buzz');
  [tv, a, b].forEach(s => s.close());

  // Money with captains: only the captain answers; the host can move the captaincy
  const h = client(url), a1 = client(url), a2 = client(url), b1 = client(url);
  const r = await h.req('room:create', { game: 'money', display: true });
  await a1.req('room:join', { game: 'money', code: r.code, name: 'أحمد', team: 'A' });
  await a2.req('room:join', { game: 'money', code: r.code, name: 'علي', team: 'A' });
  await b1.req('room:join', { game: 'money', code: r.code, name: 'منى', team: 'B' });
  assert.strictEqual((await h.act('team', { team: 'A' })).ok, false, 'display cannot join a team');
  await h.act('settings', { random: true, answerBy: 'captain' });
  await h.until(s => s.players.length === 4 && s.answerBy === 'captain');
  const id = n => h.state.players.find(p => p.name === n).id;
  assert.strictEqual(h.state.captains.A, id('أحمد'), 'earliest member is captain by default');
  assert((await h.act('captain', { playerId: id('علي') })).ok);
  await h.until(s => s.captains.A === id('علي'));
  assert((await h.act('start')).ok);
  await a1.until(s => s.phase === 'pick');
  assert.strictEqual((await a1.act('pick', { col: 0, row: 0 })).ok, false, 'non-captain cannot pick');
  assert((await a2.act('pick', { col: 0, row: 0 })).ok, 'captain picks');
  const q = (await a2.until(s => s.phase === 'question')).question;
  assert.strictEqual((await a1.act('answer', { index: 0 })).ok, false, 'non-captain cannot answer');
  assert((await a2.act('answer', { index: answerIndex(q) })).ok, 'captain answers');
  // captain drops → teammate takes over automatically
  a2.disconnect();
  await h.until(s => s.captains.A === id('أحمد'));
  [h, a1, b1].forEach(s => s.close());
  console.log('✓ display seat (no score, host, cannot play) + captains (gate, host change, auto fallback)');
}

async function testSecurity(url) {
  // CORS: foreign sites are refused, the GitHub Pages site and same-origin are allowed
  const probe = origin => fetch(url + '/socket.io/?EIO=4&transport=polling', { headers: origin ? { Origin: origin } : {} }).then(r => r.status);
  assert.strictEqual(await probe('https://evil.example'), 403, 'foreign origin refused');
  assert.strictEqual(await probe('https://abdualhumud.github.io'), 200, 'pages origin allowed');
  assert.strictEqual(await probe(null), 200, 'no origin (same-origin / tools) allowed');
  // security headers
  const res = await fetch(url + '/api/health');
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert(!res.headers.get('x-powered-by'), 'no x-powered-by');
  assert(/frame-ancestors 'self'/.test(res.headers.get('content-security-policy') || ''), 'CSP header');
  assert(/script-src 'self'(;|$)/.test(res.headers.get('content-security-policy') || ''), 'CSP: scripts from self only');
  for (const bad of ['/%', '/Gathering-games/%E0%A4%A', '/nope/../../etc/passwd', '/Gathering-games/..%2f..%2fpackage.json']) {
    const r404 = await fetch(url + bad);
    const body = await r404.text();
    assert(!/at .*\.js:\d+|node_modules|"dependencies"/.test(body), 'no stack trace / file leak for ' + bad);
  }
  // names: invisible / direction-override characters are stripped
  const a = client(url);
  const r = await a.req('room:create', { game: 'asbiqhum', name: '\u202Eسارة\u200B<b>' });
  assert(r.ok);
  await a.until(s => s.players.length === 1);
  assert.strictEqual(a.state.players[0].name, 'سارةb', 'cleaned name');
  assert.strictEqual((await a.req('room:create', { game: 'asbiqhum', name: '\u3164\u200B\u061C' })).ok, false, 'invisible-only name refused');
  // room-creation flood from one address is cut off
  let refused = false;
  for (let i = 0; i < 40 && !refused; i++) refused = !(await a.req('room:create', { game: 'asbiqhum', name: 'x' })).ok;
  assert(refused, 'room creation is rate limited per address');
  // guessing room codes is cut off after a few misses per minute
  let codeLimited = false;
  for (let i = 0; i < 40 && !codeLimited; i++) {
    const g = await a.req('room:join', { game: 'asbiqhum', code: 'QQQQ' + 'ABCDEFGHJK'[i % 10], name: 'x' });
    codeLimited = !!g.limited;
  }
  assert(codeLimited, 'room-code guessing is rate limited per address');
  a.close();
  // connection flood from one address is cut off
  // (a forged X-Forwarded-For per socket must not bypass it)
  const many = Array.from({ length: 45 }, (_, i) => connect(url, { transports: ['websocket'], forceNew: true, reconnection: false,
    extraHeaders: { 'X-Forwarded-For': `203.0.113.${i}` } }));
  const results = await Promise.all(many.map(s => new Promise(res => { s.on('connect', () => res('ok')); s.on('connect_error', () => res('refused')); })));
  assert(results.includes('refused'), 'too many sockets from one address refused');
  many.forEach(s => s.close());
  console.log('✓ security: CORS allow-list, headers + CSP, no stack traces, name cleaning, room-creation + code-guessing + connection limits (forged X-Forwarded-For ignored)');
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  try {
    await testRobustness(url);
    await testAsbiqhum(url);
    await testMoney(url);
    await testHuroof(url);
    await testPictures(url);
    await testDisplayAndCaptain(url);
    await testSecurity(url);   // last: it uses up this address's quotas
    const health = await (await fetch(url + '/api/health')).json();
    assert.strictEqual(health.status, 'ok');
    console.log('✓ health', JSON.stringify(health));
    console.log('ALL ROOM TESTS PASSED');
    process.exit(0);
  } catch (e) {
    console.error('✗', e);
    process.exit(1);
  }
})();
