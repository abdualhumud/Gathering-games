// صور وكلمات (Pictures) — online «الكل ضد الكل».
// phase: lobby → round → result → … → over
//  • Everyone sees the same pictures and the letter tiles; each player types/taps their own guess.
//  • Correct: points by speed (100 × time left / round time, min 20), +20 for the first solver,
//    −20 per hint the player used (never below 10). Wrong guesses cost nothing (max 30 per round).
//  • The round ends when every active player solved it or the clock runs out.
//  • The answer never leaves the server before the round ends; hints are per player.
const { BaseGame } = require('./base');
const { PICTURES, isCorrect } = require('../pictures');

const RESULT_MS = 4500;
const ROUND_OPTIONS = [5, 10, 15];
const TIME_OPTIONS = [30, 45, 60];
const LANGS = ['ar', 'en', 'mix'];
const MAX_GUESSES = 30;
const AR_DECOYS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');
const EN_DECOYS = 'abcdefghijklmnopqrstuvwxyz'.split('');

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
function tilesFor(p) {
  const need = [...p.answer.replace(/\s/g, '')];
  const pool = (p.lang === 'ar' ? AR_DECOYS : EN_DECOYS).filter(c => !need.includes(c));
  return shuffle([...need, ...shuffle(pool).slice(0, Math.max(3, Math.min(6, 14 - need.length)))]);
}

class PicturesGame extends BaseGame {
  constructor(room, options) {
    super(room);
    this.total = ROUND_OPTIONS.includes(options.rounds) ? options.rounds : 10;
    this.seconds = TIME_OPTIONS.includes(options.seconds) ? options.seconds : 45;
    this.lang = LANGS.includes(options.lang) ? options.lang : 'mix';
    this.scores = {};
    this.usedIds = new Set();
    this.reset();
  }

  reset() {
    this.list = [];
    this.idx = -1;
    this.current = null;
    this.tiles = [];
    this.per = {};          // playerId → { solved, points, hints, revealed, guesses, hintText }
    this.order = [];        // solver ids in order
    this.result = null;
  }

  onJoin(p) { if (p.role !== 'display') this.scores[p.id] = 0; }
  onLeave(p) { delete this.scores[p.id]; delete this.per[p.id]; this.checkAllSolved(); }

  handle(player, type, data) {
    switch (type) {
      case 'settings': {
        if (!this.isHost(player) || this.phase !== 'lobby') return 'للمضيف قبل البدء فقط';
        if (ROUND_OPTIONS.includes(data.rounds)) this.total = data.rounds;
        if (TIME_OPTIONS.includes(data.seconds)) this.seconds = data.seconds;
        if (LANGS.includes(data.lang)) this.lang = data.lang;
        return null;
      }
      case 'start': return this.start(player);
      case 'guess': return this.guess(player, data.text);
      case 'hint': return this.hint(player, data.kind);
      case 'next': {
        if (!this.isHost(player) || this.phase !== 'result') return 'غير متاح الآن';
        this.advance();
        return null;
      }
      case 'skip': {
        if (!this.isHost(player) || this.phase !== 'round') return 'غير متاح الآن';
        this.endRound();
        return null;
      }
      case 'restart': {
        if (!this.isHost(player) || this.phase !== 'over') return 'غير متاح الآن';
        this.stopTimer();
        this.reset();
        this.phase = 'lobby';
        return null;
      }
      default: return 'إجراء غير معروف';
    }
  }

  start(player) {
    if (!this.isHost(player)) return 'المضيف فقط يبدأ اللعبة';
    if (this.phase !== 'lobby') return 'اللعبة بدأت';
    if (this.room.activePlayers().length < 1) return 'تحتاج لاعباً واحداً على الأقل';
    let pool = PICTURES.filter(p => (this.lang === 'mix' || p.lang === this.lang) && !this.usedIds.has(p.id));
    if (pool.length < this.total) {
      this.usedIds.clear();
      pool = PICTURES.filter(p => this.lang === 'mix' || p.lang === this.lang);
    }
    this.reset();
    // easy → hard ramp, multi-picture puzzles preferred
    const pick = shuffle(pool).sort((a, b) => (b.pics.length > 1) - (a.pics.length > 1)).slice(0, this.total * 2);
    this.list = shuffle(pick).slice(0, this.total).sort((a, b) => a.level - b.level);
    this.list.forEach(p => this.usedIds.add(p.id));
    for (const id of Object.keys(this.scores)) this.scores[id] = 0;
    this.nextRound();
    return null;
  }

  nextRound() {
    this.idx++;
    if (this.idx >= this.list.length) { this.finish(); return; }
    this.current = this.list[this.idx];
    this.tiles = tilesFor(this.current);
    this.per = {};
    this.order = [];
    this.result = null;
    this.phase = 'round';
    this.countdown(this.seconds, () => this.endRound());
  }

  me(id) {
    if (!this.per[id]) this.per[id] = { solved: false, points: 0, hints: 0, revealed: 0, guesses: 0, hintText: false };
    return this.per[id];
  }

  guess(player, text) {
    if (player.role === 'display') return 'شاشة العرض لا تلعب';
    if (this.phase !== 'round') return null;
    if (typeof text !== 'string' || !text.trim() || text.length > 60) return 'إجابة غير صالحة';
    const m = this.me(player.id);
    if (m.solved) return null;
    if (m.guesses >= MAX_GUESSES) return 'انتهت محاولاتك لهذه الجولة';
    m.guesses++;
    if (!isCorrect(this.current, text)) { m.lastWrong = Date.now(); return 'خطأ — حاول مرة ثانية'; }
    const left = this.msLeft() / 1000;
    let points = Math.max(20, Math.round(100 * left / this.seconds));
    if (!this.order.length) points += 20;
    points = Math.max(10, points - 20 * m.hints);
    m.solved = true;
    m.points = points;
    this.order.push(player.id);
    this.scores[player.id] = (this.scores[player.id] || 0) + points;
    this.checkAllSolved();
    return null;
  }

  hint(player, kind) {
    if (player.role === 'display' || this.phase !== 'round') return 'غير متاح الآن';
    const m = this.me(player.id);
    if (m.solved) return null;
    const len = this.current.answer.replace(/\s/g, '').length;
    if (kind === 'letter') {
      if (m.revealed >= Math.max(1, len - 1) || m.revealed >= 3) return 'لا مزيد من الحروف';
      m.revealed++;
    } else if (kind === 'text') {
      if (!this.current.hint || m.hintText) return 'لا يوجد تلميح';
      m.hintText = true;
    } else return 'تلميح غير معروف';
    m.hints++;
    return null;
  }

  checkAllSolved() {
    if (this.phase !== 'round') return;
    const active = this.room.activePlayers();
    if (active.length && active.every(p => this.per[p.id] && this.per[p.id].solved)) this.endRound();
  }

  endRound() {
    if (this.phase !== 'round') return;
    this.phase = 'result';
    this.result = { answer: this.current.answer, solvers: this.order.map(id => ({ id, points: this.per[id].points })) };
    this.after(RESULT_MS, () => this.advance());
  }

  advance() {
    if (this.idx + 1 >= this.list.length) this.finish();
    else this.nextRound();
  }

  finish() {
    this.stopTimer();
    this.phase = 'over';
    this.current = null;
  }

  view(id) {
    const c = this.current;
    const m = this.per[id] || { solved: false, hints: 0, revealed: 0, hintText: false, points: 0 };
    const playing = c && (this.phase === 'round' || this.phase === 'result');
    const flat = c ? [...c.answer.replace(/\s/g, '')] : [];
    return {
      phase: this.phase,
      total: this.total,
      seconds: this.seconds,
      lang: this.lang,
      idx: this.idx,
      puzzle: playing ? {
        id: c.id,
        pics: c.pics,
        lang: c.lang,
        words: c.answer.split(' ').map(w => w.length),   // slot layout only
        tiles: this.tiles,
        hasHint: !!c.hint,
      } : null,
      mine: playing ? {
        solved: m.solved,
        points: m.points,
        revealed: flat.slice(0, m.revealed),
        hint: m.hintText ? c.hint : null,
        hints: m.hints,
      } : null,
      solved: this.order,
      result: this.phase === 'result' ? this.result : null,
      scores: this.scores,
      timer: this.timerView(),
    };
  }
}

module.exports = { PicturesGame };
