// ألعاب التجمعات — game server (Express + Socket.IO).
//
// Socket protocol (all requests use acknowledgements: socket.emit(evt, data, ack)):
//   room:create { game, name, team?, options? }  → ack { ok, code, playerId, token }
//   room:join   { game, code, name, team? }      → ack { ok, code, playerId, token }
//   room:rejoin { game, code, token }            → ack { ok, code, playerId, token }
//   room:leave  {}                               → ack { ok }
//   room:action { type, ...payload }             → ack { ok } | { ok:false, error }
// Server → client:
//   room:state  <per-player view>   (after every change)
//   room:replaced                   (same seat opened on another tab/device)
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');
const cors = require('cors');
const { RoomManager, cleanName, tokenMatches } = require('./rooms');
const { AsbiqhumGame } = require('./games/asbiqhum');
const { HuroofGame } = require('./games/huroof');
const { MoneyBoardGame, VALID_CATEGORIES } = require('./games/moneyboard');
const { PicturesGame } = require('./games/pictures');
const { questions } = require('./questions');

const PORT = process.env.PORT || 3001;

// ── Who may connect from a browser ────────────────────────────────────────────
// Same-origin pages (the server hosting the site) and requests without an Origin
// header (curl, health checks) are always allowed. Other origins must be listed in
// CORS_ORIGIN (comma-separated; "*" = anyone). Default: the GitHub Pages site +
// local development.
const DEFAULT_ORIGINS = ['https://abdualhumud.github.io'];
const ORIGINS = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
const ALLOW_ANY = ORIGINS.includes('*');
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/;
function originAllowed(origin, host) {
  if (!origin || ALLOW_ANY) return true;
  try { if (new URL(origin).host === host) return true; } catch { return false; }
  return DEFAULT_ORIGINS.includes(origin) || ORIGINS.includes(origin) || LOCAL.test(origin);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);   // behind Render's proxy: req.ip / protocol come from X-Forwarded-*

// Content-Security-Policy for everything the server sends (the built index.html also
// carries the same policy as a <meta>; the header adds frame-ancestors, which a meta can't).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https: wss: http: ws:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// Security headers for everything the server sends
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(cors((req, cb) => cb(null, { origin: originAllowed(req.header('Origin'), req.header('Host')) })));

const server = http.createServer(app);
const io = new Server(server, {
  // Origin is checked in allowRequest (needs the Host header for same-origin pages).
  allowRequest: (req, cb) => cb(null, originAllowed(req.headers.origin, req.headers.host)),
  cors: { origin: (origin, cb) => cb(null, true), methods: ['GET', 'POST'] },
  pingInterval: 20000,
  pingTimeout: 25000,
  maxHttpBufferSize: 1e5,
});

// ── Per-IP limits (simple in-memory abuse guard) ──────────────────────────────
// Generous on purpose: at a gathering everyone shares the home Wi-Fi's public IP.
const MAX_SOCKETS_PER_IP = Number(process.env.GG_MAX_SOCKETS_PER_IP) || 40;
const CREATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_CREATES_PER_IP = Number(process.env.GG_MAX_CREATES_PER_IP) || 12;
const CONN_WINDOW_MS = 60 * 1000;
const MAX_CONN_PER_MIN = Number(process.env.GG_MAX_CONN_PER_MIN) || 120;   // reconnect storms
const socketsByIp = new Map();   // ip → count
const createsByIp = new Map();   // ip → [timestamps]
const connsByIp = new Map();     // ip → { start, n }
// Wrong room codes / seat tokens per IP per minute: stops guessing room codes (5 chars)
// to wander into strangers' lobbies.
const MAX_CODE_MISSES = Number(process.env.GG_MAX_CODE_MISSES) || 30;
const missesByIp = new Map();    // ip → { start, n }

// The client address used for the limits above. The first X-Forwarded-For hop is
// written by the client itself (spoofable — anyone could pretend to be a new IP and
// bypass every limit), so it is never trusted on its own:
//  • GG_IP_HEADER set → that header (set by your proxy; for X-Forwarded-For the
//    LAST hop is used, i.e. the one your proxy appended)
//  • on Render (env RENDER) → CF-Connecting-IP, which Render's Cloudflare edge
//    always overwrites, else the last X-Forwarded-For hop
//  • otherwise (no proxy) → the TCP peer address
const IP_HEADER = (process.env.GG_IP_HEADER || (process.env.RENDER ? 'cf-connecting-ip' : '')).toLowerCase();
const lastHop = v => (typeof v === 'string' ? v.split(',').map(x => x.trim()).filter(Boolean).pop() : '') || '';
function clientIp(socket) {
  const h = socket.handshake.headers;
  let ip = '';
  if (IP_HEADER) ip = lastHop(h[IP_HEADER]);
  if (!ip && (IP_HEADER || process.env.RENDER)) ip = lastHop(h['x-forwarded-for']);
  return (ip || socket.handshake.address || 'unknown').slice(0, 64);
}
// fixed one-minute window counter: count(map, ip) → hits in the current window
function bump(map, ip, add = 1) {
  const now = Date.now();
  const e = map.get(ip);
  if (!e || now - e.start > CONN_WINDOW_MS) { map.set(ip, { start: now, n: add }); return add; }
  e.n += add;
  return e.n;
}
const mayConnect = ip => bump(connsByIp, ip) <= MAX_CONN_PER_MIN;
const tooManyMisses = ip => bump(missesByIp, ip, 0) >= MAX_CODE_MISSES;
const missed = ip => bump(missesByIp, ip);
const MISS_ERROR = 'محاولات كثيرة برمز غير صحيح — انتظر دقيقة';
io.use((socket, next) => {
  const ip = clientIp(socket);
  if (!mayConnect(ip)) return next(new Error('too many connections'));
  const n = socketsByIp.get(ip) || 0;
  if (n >= MAX_SOCKETS_PER_IP) return next(new Error('too many connections'));
  socketsByIp.set(ip, n + 1);
  socket.data.ip = ip;
  socket.on('disconnect', () => {
    const left = (socketsByIp.get(ip) || 1) - 1;
    if (left > 0) socketsByIp.set(ip, left); else socketsByIp.delete(ip);
  });
  next();
});
function mayCreateRoom(ip) {
  const now = Date.now();
  const recent = (createsByIp.get(ip) || []).filter(t => now - t < CREATE_WINDOW_MS);
  if (recent.length >= MAX_CREATES_PER_IP) { createsByIp.set(ip, recent); return false; }
  recent.push(now);
  createsByIp.set(ip, recent);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, ts] of createsByIp) if (!ts.some(t => now - t < CREATE_WINDOW_MS)) createsByIp.delete(ip);
  for (const map of [connsByIp, missesByIp]) for (const [ip, e] of map) if (now - e.start > CONN_WINDOW_MS) map.delete(ip);
}, 60 * 1000).unref();

const rooms = new RoomManager(io, {
  asbiqhum: AsbiqhumGame,
  huroof: HuroofGame,
  money: MoneyBoardGame,
  pictures: PicturesGame,
});

// ── REST ──────────────────────────────────────────────────────────────────────
const startedAt = Date.now();
app.get('/api/health', (req, res) => res.json({
  status: 'ok',
  uptimeSec: Math.round((Date.now() - startedAt) / 1000),
  questions: questions.length,
  ...rooms.stats(),
}));
// Your own IP as the abuse limits see it (lets the operator check the proxy header on the host).
app.get('/api/ip', (req, res) => res.json({ ip: clientIp({ handshake: { headers: req.headers, address: req.socket.remoteAddress } }) }));
app.get('/api/categories', (req, res) => res.json({ categories: VALID_CATEGORIES }));

// ── Static client (when the server also hosts the site) ───────────────────────
// The client is built with base "/Gathering-games/" (GitHub Pages), so serve it
// there — and also straight at the bare root (no redirect hop; asset URLs are absolute).
const dist = path.join(__dirname, '../client/dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use('/Gathering-games', express.static(dist, { maxAge: '1h', index: 'index.html' }));
  app.get('/', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));
  app.get('/Gathering-games/*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('/', (req, res) => res.type('text').send('Gathering Games server is running. See /api/health'));
}

// Unknown paths and errors (e.g. a malformed %-encoded URL): plain text, never a stack trace.
app.use((req, res) => res.status(404).type('text').send('Not found'));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number.isInteger(err && err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('[http]', err);
  res.status(status).type('text').send(status === 500 ? 'Server error' : 'Bad request');
});

// ── Socket.IO ─────────────────────────────────────────────────────────────────
const RATE_WINDOW_MS = 1000;
const RATE_MAX = Number(process.env.GG_RATE_MAX) || 25;

io.on('connection', (socket) => {
  let windowStart = Date.now(), count = 0;
  const limited = () => {
    const now = Date.now();
    if (now - windowStart > RATE_WINDOW_MS) { windowStart = now; count = 0; }
    count++;
    if (count > RATE_MAX * 8) socket.disconnect(true);   // flooding: drop the connection
    return count > RATE_MAX;
  };

  // Wrap every handler: validate the ack, never let an exception kill the process.
  const on = (event, handler) => socket.on(event, (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (limited()) return reply({ ok: false, error: 'طلبات كثيرة — تمهّل قليلاً' });
    try {
      const out = handler(data && typeof data === 'object' ? data : {});
      reply(out || { ok: true });
    } catch (e) {
      console.error(`[socket ${event}]`, e);
      reply({ ok: false, error: 'خطأ في الخادم' });
    }
  });

  const leaveCurrent = () => {
    const cur = rooms.ofSocket(socket.id);
    if (!cur) return;
    socket.leave(cur.room.code);
    rooms.bySocket.delete(socket.id);
    const { room, player } = cur;
    if (room.game.phase === 'lobby') room.removePlayer(player.id);
    else room.detach(player);   // keeps the seat, marks the room empty if nobody is left
    if (room.players.size === 0) { room.destroy(); rooms.rooms.delete(room.code); return; }
    if (room.hostId === player.id) room.pickNewHost();
    room.broadcast();
  };

  const seat = (room, player) => {
    room.attach(player, socket);
    room.broadcast();
    return { ok: true, code: room.code, playerId: player.id, token: player.token };
  };

  // display: true → this device is the TV screen: it hosts the room but does not play.
  on('room:create', ({ game, name, team, options, display }) => {
    const n = cleanName(name) || (display ? 'شاشة العرض' : '');
    if (!n) return { ok: false, error: 'أدخل اسمك' };
    if (!rooms.types[game]) return { ok: false, error: 'لعبة غير معروفة' };
    if (!mayCreateRoom(socket.data.ip)) return { ok: false, error: 'أنشأت غرفاً كثيرة — انتظر قليلاً ثم حاول' };
    const room = rooms.create(game, options && typeof options === 'object' ? options : {});
    if (!room) return { ok: false, error: 'الخادم مشغول الآن — حاول بعد قليل' };
    leaveCurrent();
    const { player, error } = display
      ? room.addPlayer(n, { team: null, role: 'display' })
      : room.addPlayer(n, { team: room.game.normaliseTeam ? room.game.normaliseTeam(team) : null });
    if (error) return { ok: false, error };
    console.log(`[${game}] room ${room.code} created`);
    return seat(room, player);
  });

  on('room:join', ({ game, code, name, team }) => {
    const n = cleanName(name);
    if (!n) return { ok: false, error: 'أدخل اسمك' };
    if (tooManyMisses(socket.data.ip)) return { ok: false, error: MISS_ERROR, limited: true };
    const room = rooms.get(code);
    if (!room || room.type !== game) { missed(socket.data.ip); return { ok: false, error: 'الغرفة غير موجودة — تأكد من الرمز' }; }
    if (room.game.phase !== 'lobby') return { ok: false, error: 'اللعبة بدأت بالفعل' };
    leaveCurrent();
    const { player, error } = room.addPlayer(n, { team: room.game.normaliseTeam ? room.game.normaliseTeam(team) : null });
    if (error) return { ok: false, error };
    return seat(room, player);
  });

  on('room:rejoin', ({ game, code, token }) => {
    if (tooManyMisses(socket.data.ip)) return { ok: false, error: MISS_ERROR, limited: true };
    const room = rooms.get(code);
    if (!room || room.type !== game || typeof token !== 'string' || token.length > 64) { missed(socket.data.ip); return { ok: false, error: 'انتهت الغرفة', gone: true }; }
    const player = [...room.players.values()].find(p => tokenMatches(p.token, token));
    if (!player) { missed(socket.data.ip); return { ok: false, error: 'انتهت جلستك في هذه الغرفة', gone: true }; }
    // moving to another seat (other room / other seat) → leave the current one first,
    // so the old seat doesn't stay "connected" forever on this socket
    const cur = rooms.ofSocket(socket.id);
    if (cur && cur.player !== player) leaveCurrent();
    return seat(room, player);
  });

  on('room:leave', () => { leaveCurrent(); return { ok: true }; });

  on('room:action', (data) => {
    const cur = rooms.ofSocket(socket.id);
    if (!cur) return { ok: false, error: 'لست في غرفة', gone: true };
    const { room, player } = cur;
    const type = typeof data.type === 'string' ? data.type : '';
    // Host-only room management shared by all games
    if (type === 'kick') {
      if (room.hostId !== player.id) return { ok: false, error: 'للمضيف فقط' };
      const target = room.players.get(data.playerId);
      if (!target || target.id === player.id) return { ok: false, error: 'لاعب غير موجود' };
      if (target.socketId) {
        const s = io.sockets.sockets.get(target.socketId);
        if (s) { s.leave(room.code); s.emit('room:kicked'); }
        rooms.bySocket.delete(target.socketId);
      }
      room.removePlayer(target.id);
      room.broadcast();
      return { ok: true };
    }
    const error = room.game.handle(player, type, data);
    room.broadcast();
    return error ? { ok: false, error } : { ok: true };
  });

  socket.on('disconnect', () => {
    const cur = rooms.ofSocket(socket.id);
    rooms.bySocket.delete(socket.id);
    if (!cur || cur.player.socketId !== socket.id) return;
    cur.room.detach(cur.player);
    cur.room.broadcast();
  });
});

process.on('unhandledRejection', e => console.error('unhandledRejection', e));
process.on('uncaughtException', e => console.error('uncaughtException', e));

if (require.main === module) {
  server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
}

module.exports = { app, server, io, rooms };
