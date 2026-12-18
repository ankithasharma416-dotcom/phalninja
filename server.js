// Phal Ninja server: serves the game, relays phone controllers -> laptop, and runs online rooms so friends in different places can play the same match.
// Up to 2 phones can join one laptop (solo or local duel). Online rooms hold up to 6 players, each on their own device.
//
// Two modes:
//  1. Local (default): serves HTTPS with a self-made certificate (browsers show a warning).
//  2. Hosted: when deployed on Render/Railway/Fly (or BEHIND_PROXY=1 / PUBLIC_URL is set) it serves
//     plain HTTP and the hosting provider supplies a real, trusted HTTPS address. No warning, works on iPhone.
const express = require('express');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');
const selfsigned = require('selfsigned');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const BEHIND_PROXY = !!(
  PUBLIC_URL || process.env.BEHIND_PROXY === '1' ||
  process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME
);

function lanIP() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const candidates = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) candidates.push({ name, address: i.address });
    }
  }
  const bad = /(docker|vbox|vmware|veth|br-|virtual|wsl|hyper-v|vethernet)/i;
  const good = candidates.filter(c => !bad.test(c.name));
  const pick = (good.length ? good : candidates)[0];
  return pick ? pick.address : 'localhost';
}

function code() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[Math.floor(Math.random() * letters.length)];
  return s;
}

// Player names come from phones: strip anything that could be used to inject markup, keep it short.
function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f<>&"'`]/g, '').trim().slice(0, 14);
}

(async () => {
  const ip = lanIP();
  const app = express();
  app.use('/vendor/hands', express.static(path.join(__dirname, 'node_modules', '@mediapipe', 'hands')));   // hand-tracking model + wasm, served by us (no CDN)
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/healthz', (_req, res) => res.type('text').send('ok'));

  let server;
  if (BEHIND_PROXY) {
    server = http.createServer(app); // the host provides HTTPS in front of us
  } else {
    const pems = await selfsigned.generate([{ name: 'commonName', value: ip }], {
      days: 365,
      keySize: 2048,
      algorithm: 'sha256',
      extensions: [{
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
          ...(ip !== 'localhost' ? [{ type: 7, ip }] : []),
        ],
      }],
    });
    server = https.createServer({ key: pems.private, cert: pems.cert }, app);
  }

  const io = new Server(server, { cors: { origin: '*' } });

  // Address the phone should open. Hosted: taken from the request the laptop used (so no setup needed).
  function baseUrl(socket) {
    if (PUBLIC_URL) return PUBLIC_URL;
    if (!BEHIND_PROXY) return `https://${ip}:${PORT}`;
    const h = socket.handshake.headers;
    const first = v => String(v || '').split(',')[0].trim();
    const host = first(h['x-forwarded-host']) || h.host;
    const proto = first(h['x-forwarded-proto']) || 'http';
    return `${proto}://${host}`;
  }

  // room: { host: socketId, slots: [slot|null, slot|null], pending: Set<socketId> }
  // slot: { pid, sock, name, ready, connected }
  const rooms = new Map();

  const lobbyOf = r => ({
    players: r.slots.map((s, i) => s ? { slot: i, name: s.name, connected: s.connected, ready: s.ready } : null),
    pending: r.pending.size,
  });
  const pushLobby = c => { const r = rooms.get(c); if (r) io.to(r.host).emit('lobby', lobbyOf(r)); };


  // ---------- Online rooms: every player is on their own device, anywhere. The server only shares names, scores and the seed. ----------
  const orooms = new Map();   // code -> { host, status: 'lobby'|'playing'|'over', players: Map(socketId -> {id,name,score,final}), timer, push }
  const MAX_ONLINE = 6;
  const onView = r => ({
    code: r.code, host: r.host, status: r.status,
    players: [...r.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score, final: p.final })),
  });
  const onPush = r => io.to('o:' + r.code).emit('on:lobby', onView(r));
  const onPushSoon = r => { if (r.push) return; r.push = setTimeout(() => { r.push = null; onPush(r); }, 120); };   // many score updates per second -> batch them
  function onFinish(r) {
    if (r.status !== 'playing') return;
    clearTimeout(r.timer); r.status = 'over';
    const ranking = [...r.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score })).sort((a, b) => b.score - a.score);
    io.to('o:' + r.code).emit('on:result', { ranking });
    onPush(r);
  }
  function onRemove(socket) {
    const c = socket.data.oroom, r = orooms.get(c);
    socket.data.oroom = null; socket.leave('o:' + c);
    if (!r) return;
    r.players.delete(socket.id);
    if (!r.players.size) { clearTimeout(r.timer); clearTimeout(r.push); orooms.delete(c); return; }
    if (r.host === socket.id) r.host = r.players.keys().next().value;       // the next player becomes host
    if (r.status === 'playing' && [...r.players.values()].every(p => p.final)) onFinish(r);
    onPush(r);
  }

  io.on('connection', (socket) => {
    // ---- Laptop (game screen) ----
    socket.on('host:create', async (_, ack) => {
      let c;
      do { c = code(); } while (rooms.has(c));
      rooms.set(c, { host: socket.id, slots: [null, null], pending: new Set() });
      socket.data.role = 'host';
      socket.data.room = c;
      socket.join(c);
      const url = `${baseUrl(socket)}/controller.html?room=${c}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 380, color: { dark: '#0b0c1c', light: '#ffffff' } });
      ack && ack({ code: c, url, qr });
      pushLobby(c);
    });

    // ---- Phone: step 1, the page was opened (so the laptop can hide its QR code right away) ----
    socket.on('ctrl:hello', ({ room } = {}, ack) => {
      const key = String(room || '').toUpperCase();
      const r = rooms.get(key);
      if (!r) return ack && ack({ ok: false, error: 'Room not found. Scan the QR code on the laptop again.' });
      socket.data.role = 'ctrl';
      socket.data.room = key;
      socket.data.slot = -1;
      r.pending.add(socket.id);
      pushLobby(key);
      const others = r.slots.filter(s => s && s.connected).map(s => s.name);
      ack && ack({ ok: true, others });
    });

    // ---- Phone: step 2, the player typed a name and joined ----
    socket.on('ctrl:join', ({ room, name, pid } = {}, ack) => {
      const key = String(room || '').toUpperCase();
      const r = rooms.get(key);
      if (!r) return ack && ack({ ok: false, error: 'Room not found. Scan the QR code on the laptop again.' });
      const id = String(pid || socket.id);
      let i = r.slots.findIndex(s => s && s.pid === id);      // same phone coming back keeps its slot
      if (i < 0) i = r.slots.findIndex(s => !s);              // free slot
      if (i < 0) i = r.slots.findIndex(s => !s.connected);    // take over a player who left
      if (i < 0) return ack && ack({ ok: false, error: 'Both player spots are taken (2 players max).' });

      const old = r.slots[i];
      if (old && old.connected && old.sock !== socket.id) {   // same phone refreshed: drop the stale connection
        const oldSock = io.sockets.sockets.get(old.sock);
        if (oldSock) { oldSock.data.slot = -1; oldSock.disconnect(true); }
      }
      let nm = cleanName(name) || `Player ${i + 1}`;
      const other = r.slots[1 - i];
      if (other && other.name.toLowerCase() === nm.toLowerCase()) nm = `${nm} ${i + 1}`;

      r.slots[i] = { pid: id, sock: socket.id, name: nm, ready: false, connected: true };
      r.pending.delete(socket.id);
      socket.data.role = 'ctrl';
      socket.data.room = key;
      socket.data.slot = i;
      pushLobby(key);
      ack && ack({ ok: true, slot: i, name: nm });
    });

    // Phone -> laptop: pointer position (0..1), tagged with the player slot
    socket.on('aim', (d) => {
      const r = rooms.get(socket.data.room);
      const i = socket.data.slot;
      if (r && socket.data.role === 'ctrl' && i >= 0 && d && typeof d.x === 'number' && typeof d.y === 'number') {
        io.to(r.host).volatile.emit('aim', { slot: i, x: d.x, y: d.y });
      }
    });
    socket.on('action', (d) => {
      const r = rooms.get(socket.data.room);
      const i = socket.data.slot;
      if (!r || socket.data.role !== 'ctrl' || i < 0 || !d) return;
      if (d.type === 'ready' && r.slots[i]) { r.slots[i].ready = true; pushLobby(socket.data.room); }
      io.to(r.host).emit('action', { slot: i, type: String(d.type || '') });
    });

    // Laptop -> one phone: feedback (vibration on Android, glow on every phone)
    socket.on('haptic', (d) => {
      const r = rooms.get(socket.data.room);
      if (!r || socket.data.role !== 'host' || !d) return;
      const s = r.slots[d.slot];
      if (s && s.connected) io.to(s.sock).volatile.emit('haptic', { ms: d.ms, big: !!d.big });
    });


    // ---- Online rooms ----
    const uniqueName = (r, raw) => {
      let nm = cleanName(raw) || 'Player', base = nm, k = 2; const taken = new Set([...r.players.values()].map(p => p.name.toLowerCase()));
      while (taken.has(nm.toLowerCase())) nm = base.slice(0, 12) + ' ' + k++;
      return nm;
    };
    socket.on('on:create', (d, ack) => {
      if (socket.data.oroom) onRemove(socket);
      let c; do { c = code(); } while (orooms.has(c));
      const r = { code: c, host: socket.id, status: 'lobby', players: new Map(), timer: null, push: null };
      orooms.set(c, r);
      r.players.set(socket.id, { id: socket.id, name: uniqueName(r, d && d.name), score: 0, final: false });
      socket.data.oroom = c; socket.join('o:' + c);
      ack && ack({ ok: true, code: c, id: socket.id });
      onPush(r);
    });
    socket.on('on:join', (d, ack) => {
      const c = String((d && d.code) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4), r = orooms.get(c);
      if (!r) return ack && ack({ ok: false, error: 'No room with that code. Check the code and try again.' });
      if (r.status === 'playing') return ack && ack({ ok: false, error: 'That match has already started. Ask your friend to start the next one.' });
      if (r.players.size >= MAX_ONLINE) return ack && ack({ ok: false, error: `That room is full (${MAX_ONLINE} players max).` });
      if (socket.data.oroom) onRemove(socket);
      r.players.set(socket.id, { id: socket.id, name: uniqueName(r, d && d.name), score: 0, final: false });
      socket.data.oroom = c; socket.join('o:' + c);
      ack && ack({ ok: true, code: c, id: socket.id });
      onPush(r);
    });
    socket.on('on:rename', d => {
      const r = orooms.get(socket.data.oroom), me = r && r.players.get(socket.id);
      if (!me || r.status === 'playing') return;
      const old = me.name; me.name = '\u0000'; me.name = uniqueName(r, d && d.name) || old;
      onPush(r);
    });
    socket.on('on:start', d => {
      const r = orooms.get(socket.data.oroom);
      if (!r || r.host !== socket.id || r.status === 'playing' || r.players.size < 2) return;
      const dur = Math.max(10, Math.min(180, Number(d && d.duration) || 60));
      r.status = 'playing';
      for (const p of r.players.values()) { p.score = 0; p.final = false; }
      io.to('o:' + r.code).emit('on:start', { seed: (Math.random() * 1e9) | 0, duration: dur });
      clearTimeout(r.timer); r.timer = setTimeout(() => onFinish(r), (dur + 3 + 10) * 1000);     // countdown + round + slack for slow connections
      onPush(r);
    });
    socket.on('on:score', d => {
      const r = orooms.get(socket.data.oroom); const p = r && r.players.get(socket.id);
      if (!p || r.status !== 'playing') return;
      p.score = Math.max(0, Math.min(99999, Math.floor(Number(d && d.score) || 0)));
      onPushSoon(r);
    });
    socket.on('on:final', d => {
      const r = orooms.get(socket.data.oroom); const p = r && r.players.get(socket.id);
      if (!p || r.status !== 'playing') return;
      p.score = Math.max(0, Math.min(99999, Math.floor(Number(d && d.score) || 0))); p.final = true;
      if ([...r.players.values()].every(q => q.final)) onFinish(r); else onPushSoon(r);
    });
    socket.on('on:leave', () => onRemove(socket));

    socket.on('disconnect', () => {
      if (socket.data.oroom) onRemove(socket);
      const c = socket.data.room;
      const r = rooms.get(c);
      if (!r) return;
      if (socket.data.role === 'host') {
        for (const s of r.slots) if (s && s.connected) io.to(s.sock).emit('host:gone');
        for (const id of r.pending) io.to(id).emit('host:gone');
        rooms.delete(c);
        return;
      }
      r.pending.delete(socket.id);
      const s = r.slots[socket.data.slot];
      if (s && s.sock === socket.id) { s.connected = false; s.ready = false; }
      pushLobby(c);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log('\n  SWING SLICE is running\n');
    if (BEHIND_PROXY) {
      console.log(`  Hosted mode (plain HTTP behind your host's HTTPS). Open the site's public address.\n`);
    } else {
      console.log(`  1. On your laptop open:  https://localhost:${PORT}`);
      console.log(`     (browser warning: Advanced > Proceed. It is your own server.)`);
      console.log(`  2. Scan the QR code with your phone (same Wi-Fi).`);
      console.log(`  iPhone blocks the self-made certificate: deploy it (see README) or use a tunnel.\n`);
      console.log(`  Phone address: https://${ip}:${PORT}\n`);
      if (ip === 'localhost') console.log('  Could not detect your Wi-Fi IP. Run with HOST_IP=192.168.x.x npm start\n');
    }
  });
})();
