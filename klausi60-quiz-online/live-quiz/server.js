'use strict';
/*
 * Klausis 60er – Live-Quiz. Dependency-free live voting & quiz server.
 * Run:  node server.js            (uses ./questions.json)
 *       node server.js other.json (custom question file)
 * Env:  PORT=3000  HOST_KEY=secret  JOIN_URL=https://my-public-address
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST_KEY = process.env.HOST_KEY || crypto.randomBytes(3).toString('hex');
const CONFIG_FILE = path.resolve(process.argv[2] || path.join(__dirname, 'questions.json'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const RESULTS_DIR = path.join(__dirname, 'results');
// Public address: JOIN_URL env > Render's automatic URL > questions.json joinUrl > local network IPs
const PUBLIC_URL = (process.env.JOIN_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '') || null;

// ---------------------------------------------------------------- config
function loadConfig() {
  const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  const steps = raw.steps;
  if (!Array.isArray(steps) || steps.length === 0) throw new Error('"steps" muss eine nicht-leere Liste sein');
  let quizNo = 0;
  steps.forEach((s, i) => {
    const where = `Schritt ${i + 1}`;
    if (!['sum', 'poll', 'quiz'].includes(s.type)) throw new Error(`${where}: "type" muss sum, poll oder quiz sein`);
    if (!s.question || typeof s.question !== 'string') throw new Error(`${where}: "question" fehlt`);
    if (s.type !== 'sum') {
      if (!Array.isArray(s.options) || s.options.length < 2 || s.options.length > 8)
        throw new Error(`${where}: "options" braucht 2 bis 8 Einträge`);
    }
    if (s.type === 'quiz') {
      if (s.correct === null || s.correct === undefined) {
        s.correct = null;
        console.warn(`  ⚠  ${where} ("${s.question.slice(0, 45)}…"): noch keine richtige Antwort ("correct": null) – zählt 0 Punkte.`);
      } else if (!Number.isInteger(s.correct) || s.correct < 0 || s.correct >= s.options.length)
        throw new Error(`${where}: "correct" muss der 0-basierte Index der richtigen Antwort sein (oder null)`);
      s._quizNo = ++quizNo;
    }
  });
  return {
    title: raw.title || 'Live Quiz',
    subtitle: raw.subtitle || '',
    defaultQuizTime: Number(raw.defaultQuizTime) || 20,
    speedBonus: raw.speedBonus !== false,
    autoClose: raw.autoCloseQuizWhenAllAnswered !== false,
    leaderboardSize: Number(raw.leaderboardSize) || 10,
    joinUrl: PUBLIC_URL || raw.joinUrl || null,
    steps,
    quizTotal: quizNo,
    missingCorrect: steps.filter((s) => s.type === 'quiz' && s.correct === null).length,
  };
}

let config;
try { config = loadConfig(); }
catch (e) { console.error(`\nKonnte ${CONFIG_FILE} nicht laden:\n  ${e.message}\n`); process.exit(1); }

// ---------------------------------------------------------------- state
const participants = new Map(); // pid -> { id, name, points, correct, conns }
let game;
let stepTimer = null;

function clearStepTimer() { if (stepTimer) { clearTimeout(stepTimer); stepTimer = null; } }

function resetGame() {
  clearStepTimer();
  game = {
    stepIndex: -1,
    phase: 'lobby', // lobby | open | closed | leaderboard | end
    openedAt: 0,
    endsAt: 0,
    answers: config.steps.map(() => new Map()), // per step: pid -> answer
    scored: config.steps.map(() => false),
  };
  for (const p of participants.values()) { p.points = 0; p.correct = 0; }
}
resetGame();

function stepTime(s) {
  return s.type === 'quiz' ? (Number(s.time) || config.defaultQuizTime) : (Number(s.time) || 0);
}

function openStep(i) {
  clearStepTimer();
  const s = config.steps[i];
  game.stepIndex = i;
  game.phase = 'open';
  game.answers[i] = new Map();
  game.scored[i] = false;
  game.openedAt = Date.now();
  const t = stepTime(s);
  game.endsAt = t ? game.openedAt + t * 1000 : 0;
  if (t) {
    stepTimer = setTimeout(() => {
      if (game.phase === 'open' && game.stepIndex === i) { closeStep(); broadcast(); }
    }, t * 1000 + 300);
  }
}

function closeStep() {
  if (game.phase !== 'open') return;
  clearStepTimer();
  game.phase = 'closed';
  game.endsAt = 0;
  const i = game.stepIndex;
  const s = config.steps[i];
  if (s.type === 'quiz' && !game.scored[i]) {
    for (const [pid, a] of game.answers[i]) {
      const p = participants.get(pid);
      if (p && a.correct) { p.points += a.points; p.correct += 1; }
    }
    game.scored[i] = true;
  }
  saveResults();
}

function advance() {
  const s = config.steps[game.stepIndex];
  const isLast = game.stepIndex >= config.steps.length - 1;
  switch (game.phase) {
    case 'lobby': openStep(0); break;
    case 'open': closeStep(); break;
    case 'closed':
      if (s.type === 'quiz') game.phase = 'leaderboard';
      else if (isLast) game.phase = 'end';
      else openStep(game.stepIndex + 1);
      break;
    case 'leaderboard':
      if (isLast) game.phase = 'end';
      else openStep(game.stepIndex + 1);
      break;
    default: break;
  }
}

const round2 = (x) => Math.round(x * 100) / 100;

function submitAnswer(pid, value) {
  const p = participants.get(pid);
  if (!p) return [404, { error: 'Unbekannt – bitte neu beitreten.', needJoin: true }];
  if (game.phase !== 'open') return [409, { error: 'Diese Frage ist gerade nicht offen.' }];
  const i = game.stepIndex;
  const s = config.steps[i];
  const m = game.answers[i];
  if (m.has(pid)) return [409, { error: 'Du hast schon geantwortet.' }];
  const now = Date.now();
  if (game.endsAt && now > game.endsAt + 1000) return [409, { error: 'Die Zeit ist abgelaufen!' }];

  let a;
  if (s.type === 'sum') {
    const str = String(value ?? '').trim().replace(',', '.');
    const v = Number(str);
    if (str === '' || !Number.isFinite(v)) return [400, { error: 'Bitte gib eine Zahl ein.' }];
    if (s.min != null && v < s.min) return [400, { error: `Minimum ist ${s.min}.` }];
    if (s.max != null && v > s.max) return [400, { error: `Maximum ist ${s.max}.` }];
    a = { value: s.integer ? Math.round(v) : v, at: now };
  } else {
    const idx = Number(value);
    if (!Number.isInteger(idx) || idx < 0 || idx >= s.options.length) return [400, { error: 'Ungültige Antwort.' }];
    a = { value: idx, at: now };
    if (s.type === 'quiz') {
      const total = stepTime(s) * 1000;
      const frac = Math.min(1, Math.max(0, (now - game.openedAt) / total));
      a.correct = s.correct !== null && idx === s.correct;
      a.points = a.correct ? (config.speedBonus ? Math.round(1000 - 500 * frac) : 1000) : 0;
    }
  }
  a.secs = round2((now - game.openedAt) / 1000);
  m.set(pid, a);
  if (s.type === 'quiz' && config.autoClose && m.size >= participants.size) closeStep();
  return [200, { ok: true }];
}

// ---------------------------------------------------------------- results
function stepResults(i) {
  const s = config.steps[i];
  const ans = [...game.answers[i].values()];
  if (s.type === 'sum') {
    const vals = ans.map((a) => a.value);
    const sum = vals.reduce((x, y) => x + y, 0);
    return {
      count: vals.length,
      sum: round2(sum),
      avg: vals.length ? round2(sum / vals.length) : 0,
      min: vals.length ? Math.min(...vals) : 0,
      max: vals.length ? Math.max(...vals) : 0,
    };
  }
  const counts = s.options.map(() => 0);
  ans.forEach((a) => { counts[a.value] += 1; });
  const rows = s.options.map((option, index) => ({ index, option, count: counts[index] }));
  const res = { count: ans.length, rows };
  if (s.type === 'poll') res.ranking = [...rows].sort((a, b) => b.count - a.count || a.index - b.index);
  if (s.type === 'quiz') res.correct = s.correct;
  return res;
}

function leaderboard() {
  const list = [...participants.values()].sort(
    (a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name));
  let rank = 0; let prev = null;
  return list.map((p, k) => {
    if (prev === null || p.points !== prev) { rank = k + 1; prev = p.points; }
    return { id: p.id, name: p.name, points: p.points, correct: p.correct, rank };
  });
}

function saveResults() {
  try {
    if (!fs.existsSync(RESULTS_DIR)) fs.mkdirSync(RESULTS_DIR);
    const out = {
      savedAt: new Date().toISOString(),
      title: config.title,
      steps: config.steps.map((s, i) => ({
        question: s.question, type: s.type,
        results: game.answers[i].size ? stepResults(i) : null,
      })),
      leaderboard: config.quizTotal ? leaderboard().map(({ id, ...r }) => r) : null,
    };
    fs.writeFileSync(path.join(RESULTS_DIR, 'latest-results.json'), JSON.stringify(out, null, 2));
  } catch (e) { console.error('Konnte Ergebnisse nicht speichern:', e.message); }
}

function exportCsv() {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Schritt', 'Typ', 'Frage', 'Name', 'Antwort', 'Richtig', 'Punkte', 'Sekunden'].join(';')];
  config.steps.forEach((s, i) => {
    for (const [pid, a] of game.answers[i]) {
      const p = participants.get(pid);
      const ans = s.type === 'sum' ? a.value : s.options[a.value];
      lines.push([i + 1, s.type, q(s.question), q(p ? p.name : '?'), q(ans),
        s.type === 'quiz' ? (a.correct ? 1 : 0) : '', s.type === 'quiz' ? a.points : '',
        String(a.secs).replace('.', ',')].join(';'));
    }
  });
  lines.push('');
  lines.push(['Platz', 'Name', 'Punkte', 'Richtige Antworten'].join(';'));
  leaderboard().forEach((r) => lines.push([r.rank, q(r.name), r.points, r.correct].join(';')));
  return '\uFEFF' + lines.join('\r\n');
}

// ---------------------------------------------------------------- payloads
function stepInfo(i) {
  const s = config.steps[i];
  return {
    index: i, total: config.steps.length, type: s.type, question: s.question,
    options: s.type === 'sum' ? null : s.options,
    unit: s.unit || '', min: s.min ?? null, max: s.max ?? null,
    revealText: s.revealText || '', time: stepTime(s),
    quizNo: s._quizNo || null, quizTotal: config.quizTotal,
  };
}

function buildShared() {
  const i = game.stepIndex;
  const base = {
    title: config.title,
    subtitle: config.subtitle,
    missingCorrect: config.missingCorrect,
    phase: game.phase,
    step: i >= 0 && game.phase !== 'end' ? stepInfo(i) : null,
    endsAt: game.endsAt,
    answered: i >= 0 ? game.answers[i].size : 0,
    players: participants.size,
    hasQuiz: config.quizTotal > 0,
    isLast: i >= config.steps.length - 1,
  };
  if (game.phase === 'closed' || game.phase === 'leaderboard') base.results = stepResults(i);
  return { base, lb: leaderboard() };
}

function payloadFor(role, pid, shared) {
  const { base, lb } = shared;
  const out = { ...base, serverNow: Date.now() };
  const showLb = game.phase === 'leaderboard' || (game.phase === 'end' && base.hasQuiz);
  if (showLb) out.leaderboard = lb.slice(0, config.leaderboardSize).map(({ id, ...r }) => r);

  if (role === 'host' || role === 'screen') {
    out.joinUrls = config.joinUrl ? [config.joinUrl] : lanUrls();
    out.names = [...participants.values()].map((p) => (role === 'host' ? { id: p.id, name: p.name } : { name: p.name }));
  }
  if (role === 'player') {
    const p = participants.get(pid);
    const me = lb.find((r) => r.id === pid);
    const i = game.stepIndex;
    const a = i >= 0 ? game.answers[i].get(pid) : undefined;
    out.me = {
      name: p.name, points: p.points, correct: p.correct, rank: me ? me.rank : null,
      answered: !!a, myAnswer: a ? a.value : null,
    };
    if (a && game.phase !== 'open' && config.steps[i].type === 'quiz') {
      out.me.last = { correct: a.correct, points: a.points };
    }
  }
  return out;
}

// ---------------------------------------------------------------- SSE (with polling fallback in the clients)
const clients = new Set();
let bTimer = null;

function broadcast() {
  if (bTimer) return;
  bTimer = setTimeout(() => {
    bTimer = null;
    const shared = buildShared();
    for (const c of clients) {
      if (c.role === 'player' && !participants.has(c.pid)) {
        c.res.write(`data: ${JSON.stringify({ needJoin: true })}\n\n`);
        continue;
      }
      try { c.res.write(`data: ${JSON.stringify(payloadFor(c.role, c.pid, shared))}\n\n`); } catch (e) { /* ignore */ }
    }
  }, 120);
}

setInterval(() => { for (const c of clients) { try { c.res.write('event: ping\ndata: 1\n\n'); } catch (e) { /* ignore */ } } }, 15000);

function handleEvents(req, res, url) {
  let role = url.searchParams.get('role') || 'player';
  const pid = url.searchParams.get('pid');
  if (role === 'host' && url.searchParams.get('key') !== HOST_KEY) return json(res, 403, { error: 'Falscher Host-Key' });
  if (!['host', 'screen', 'player'].includes(role)) role = 'player';

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);

  if (role === 'player' && !participants.has(pid)) {
    res.write(`data: ${JSON.stringify({ needJoin: true })}\n\n`);
    return res.end();
  }
  const c = { res, role, pid };
  clients.add(c);
  if (role === 'player') participants.get(pid).conns += 1;
  res.write(`data: ${JSON.stringify(payloadFor(role, pid, buildShared()))}\n\n`);

  req.on('close', () => {
    clients.delete(c);
    const p = role === 'player' && participants.get(pid);
    if (p) p.conns = Math.max(0, p.conns - 1);
  });
}

// ---------------------------------------------------------------- HTTP
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 10000) { reject(new Error('Body too large')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function serveStatic(res, pathname) {
  const map = { '/': 'play.html', '/host': 'host.html', '/screen': 'host.html' };
  const rel = map[pathname] || pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

function joinParticipant(body) {
  const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!name) return [400, { error: 'Bitte gib einen Namen ein.' }];
  const pid = body.pid;
  const clash = [...participants.values()].find((p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== pid);

  if (pid && participants.has(pid)) {                       // known device: allow rename
    if (clash) return [409, { error: 'Der Name ist schon vergeben – häng z. B. einen Buchstaben an.' }];
    participants.get(pid).name = name;
    return [200, { pid, name }];
  }
  if (clash) {
    // Same name, but that device is offline -> let the person reclaim their spot (keeps points).
    if (clash.conns === 0) return [200, { pid: clash.id, name: clash.name }];
    return [409, { error: 'Der Name ist schon vergeben – häng z. B. einen Buchstaben an.' }];
  }
  const id = crypto.randomUUID();
  participants.set(id, { id, name, points: 0, correct: 0, conns: 0 });
  return [200, { pid: id, name }];
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/api/events') return handleEvents(req, res, url);

    if (p === '/api/state' && req.method === 'GET') {
      const pid = url.searchParams.get('pid');
      if (pid && !participants.has(pid)) return json(res, 200, { needJoin: true });
      const role = url.searchParams.get('key') === HOST_KEY ? 'host' : (pid ? 'player' : 'screen');
      return json(res, 200, payloadFor(role, pid, buildShared()));
    }

    if (p === '/api/join' && req.method === 'POST') {
      const [code, out] = joinParticipant(await readBody(req));
      if (code === 200) broadcast();
      return json(res, code, out);
    }

    if (p === '/api/answer' && req.method === 'POST') {
      const body = await readBody(req);
      const [code, out] = submitAnswer(body.pid, body.value);
      if (code === 200) broadcast();
      return json(res, code, out);
    }

    if (p === '/api/ping') return json(res, 200, { ok: true });

    if (p === '/api/check') return json(res, url.searchParams.get('key') === HOST_KEY ? 200 : 403, {});

    if (p === '/api/export') {
      if (url.searchParams.get('key') !== HOST_KEY) return json(res, 403, { error: 'Falscher Host-Key' });
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="klausi60-ergebnisse.csv"',
      });
      return res.end(exportCsv());
    }

    if (p.startsWith('/api/host/') && req.method === 'POST') {
      if (url.searchParams.get('key') !== HOST_KEY) return json(res, 403, { error: 'Falscher Host-Key' });
      const action = p.slice('/api/host/'.length);
      const body = await readBody(req);
      if (action === 'next') advance();
      else if (action === 'close') closeStep();
      else if (action === 'reset') {
        try { config = loadConfig(); } catch (e) { return json(res, 400, { error: `questions.json fehlerhaft: ${e.message}` }); }
        resetGame();
        if (body.removePlayers) participants.clear();
      } else if (action === 'kick') {
        participants.delete(body.id);
        for (const m of game.answers) m.delete(body.id);
      } else return json(res, 404, { error: 'Unknown action' });
      broadcast();
      return json(res, 200, { ok: true });
    }

    if (req.method === 'GET') return serveStatic(res, p);
    res.writeHead(405); res.end();
  } catch (e) {
    json(res, 400, { error: e.message });
  }
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 0;

function lanUrls() {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${PORT}`);
    }
  }
  return urls.length ? urls : [`http://localhost:${PORT}`];
}

server.listen(PORT, '0.0.0.0', () => {
  const urls = config.joinUrl ? [config.joinUrl] : lanUrls();
  const base = PUBLIC_URL || `http://localhost:${PORT}`;
  console.log(`\n  ${config.title}  –  ${config.steps.length} Schritte (${config.quizTotal} Quizfragen)\n`);
  console.log('  Gäste treten bei unter:');
  urls.forEach((u) => console.log(`     ${u}`));
  console.log('\n  Moderation / Steuerung (Link nicht teilen):');
  console.log(`     ${base}/host?key=${HOST_KEY}`);
  console.log('\n  Nur-Anzeige (z. B. zweiter Beamer):');
  console.log(`     ${base}/screen\n`);
});
