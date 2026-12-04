'use strict';
/*
 * Generalprobe: simuliert N Gäste, die live verbunden sind und jede offene Frage beantworten.
 *   node simulate.js 60                                  (gegen http://localhost:3000)
 *   node simulate.js 60 https://klausi60.onrender.com    (gegen die Online-Version)
 *   node simulate.js 60 http://localhost:3000 poll       (Polling statt Live-Stream testen)
 */
const N = parseInt(process.argv[2], 10) || 60;
const BASE = (process.argv[3] || 'http://localhost:3000').replace(/\/+$/, '');
const MODE = process.argv[4] === 'poll' ? 'poll' : 'sse';

async function post(path, body) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

async function listenSse(pid, onState) {
  const res = await fetch(`${BASE}/api/events?pid=${encodeURIComponent(pid)}`);
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
      if (block.includes('event: ping')) continue;
      const line = block.split('\n').find((l) => l.startsWith('data: '));
      if (line) onState(JSON.parse(line.slice(6)));
    }
  }
}

async function listenPoll(pid, onState) {
  for (;;) {
    try { onState(await (await fetch(`${BASE}/api/state?pid=${encodeURIComponent(pid)}`)).json()); } catch (e) { /* retry */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

let updates = 0, answers = 0;
(async () => {
  for (let i = 0; i < N; i++) {
    const { pid, error } = await post('/api/join', { name: `${MODE === 'poll' ? 'Poll' : 'Bot'} ${String(i + 1).padStart(2, '0')}` });
    if (error) { console.error(error); continue; }
    const done = new Set();
    const onState = (s) => {
      updates++;
      if (s.phase !== 'open' || !s.me || s.me.answered || done.has(s.step.index)) return;
      done.add(s.step.index);
      const st = s.step;
      const value = st.type === 'sum' ? Math.floor(Math.random() * 30) : Math.floor(Math.random() * st.options.length);
      setTimeout(() => post('/api/answer', { pid, value }).then(() => answers++).catch(() => {}),
        500 + Math.random() * (st.time ? st.time * 600 : 4000));
    };
    (MODE === 'poll' ? listenPoll : listenSse)(pid, onState).catch((e) => console.error('Verbindung:', e.message));
  }
  console.log(`${N} Bots (${MODE}) sind mit ${BASE} verbunden. Spiel über die Moderationsseite steuern. Strg+C beendet.`);
  setInterval(() => console.log(`  Updates empfangen: ${updates} · Antworten gesendet: ${answers}`), 5000);
})();
