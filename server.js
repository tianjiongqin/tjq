const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT || 8080);
const CHAMPION_TURN_MS = 30_000;
const rooms = new Map();

const firstRound = [
  ['blue', 'spell'], ['red', 'spell'], ['blue', 'spell'], ['red', 'spell'], ['blue', 'spell'], ['red', 'spell'],
  ['blue', 'champ'], ['red', 'champ'], ['blue', 'champ'], ['red', 'champ'],
  ['blue', 'champ'], ['red', 'champ'], ['red', 'champ'], ['blue', 'champ'], ['blue', 'champ'], ['red', 'champ'],
  ['red', 'champ'], ['blue', 'champ'], ['red', 'champ'], ['blue', 'champ'],
  ['red', 'champ'], ['blue', 'champ'], ['blue', 'champ'], ['red', 'champ'], ['red', 'champ'], ['blue', 'champ']
];
const laterRound = firstRound.filter(([, type]) => type !== 'spell');

function makeCode() {
  let code;
  do code = crypto.randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(code));
  return code;
}
function makeToken() { return crypto.randomBytes(18).toString('hex'); }
function currentOrder(room) { return room.round === 1 ? firstRound : laterRound; }
function currentTurn(room) {
  if (room.ended) return null;
  const item = currentOrder(room)[room.step];
  return item ? { team: item[0], type: item[1], controller: item[1] === 'spell' ? 'host' : item[0] } : null;
}
function isPickStep(room) {
  const step = room.step;
  return room.round === 1
    ? (step >= 10 && step <= 15) || (step >= 20 && step <= 25)
    : (step >= 4 && step <= 9) || (step >= 14 && step <= 19);
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 100000) reject(new Error('Request too large')); });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
function publicRoom(room) {
  const turn = currentTurn(room);
  return {
    code: room.code,
    round: room.round,
    complete: !turn,
    ended: !!room.ended,
    turnTeam: turn?.team || null,
    controller: turn?.controller || null,
    deadline: room.deadline || null,
    activeChampionGroup: room.activeChampionGroup,
    events: room.events
  };
}
function send(room, message) {
  const payload = `data: ${JSON.stringify(message)}\n\n`;
  for (const client of room.clients) client.write(payload);
}
function addEvent(room, event) {
  const saved = { id: ++room.eventId, ...event };
  room.events.push(saved);
  send(room, { type: 'event', event: saved, room: publicRoom(room) });
}
function scheduleTurn(room) {
  if (room.turnTimer) clearTimeout(room.turnTimer);
  room.turnTimer = null;
  room.deadline = null;

  const turn = currentTurn(room);
  if (!turn || turn.type !== 'champ') return;

  room.deadline = Date.now() + CHAMPION_TURN_MS;
  room.turnTimer = setTimeout(() => {
    const activeTurn = currentTurn(room);
    if (!activeTurn || activeTurn.type !== 'champ' || Date.now() < room.deadline) return;
    room.step++;
    scheduleTurn(room);
    addEvent(room, { kind: 'timeout', itemType: activeTurn.type, team: activeTurn.team, round: room.round });
  }, CHAMPION_TURN_MS + 50);
}
function advanceTurn(room, event) {
  room.step++;
  scheduleTurn(room);
  addEvent(room, event);
}
function createRoom() {
  const code = makeCode();
  const token = makeToken();
  const room = {
    code,
    hostToken: token,
    members: new Map([[token, { role: 'host' }]]),
    round: 1,
    step: 0,
    activeChampionGroup: 'RP',
    deadline: null,
    turnTimer: null,
    ended: false,
    events: [],
    eventId: 0,
    clients: new Set()
  };
  rooms.set(code, room);
  scheduleTurn(room);
  return { token, role: 'host', room: publicRoom(room) };
}
function requireRoom(code, res) {
  const room = rooms.get(code);
  if (!room) { json(res, 404, { error: 'Không tìm thấy phòng.' }); return null; }
  return room;
}
function member(room, token) { return room.members.get(token); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      const page = fs.readFileSync(path.join(__dirname, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page);
    }
    if (req.method === 'POST' && url.pathname === '/api/rooms') {
      return json(res, 201, createRoom());
    }
    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'join') {
      const room = requireRoom(parts[2].toUpperCase(), res); if (!room) return;
      if (room.ended) return json(res, 409, { error: 'Phòng này đã kết thúc.' });
      const body = await readBody(req);
      const team = body.team;
      if (!['blue', 'red'].includes(team)) return json(res, 400, { error: 'Đội không hợp lệ.' });
      if ([...room.members.values()].some(person => person.role === team)) return json(res, 409, { error: 'Đội này đã có người tham gia.' });
      const token = makeToken();
      room.members.set(token, { role: team });
      send(room, { type: 'presence', team, joined: true, room: publicRoom(room) });
      return json(res, 200, { token, role: team, room: publicRoom(room) });
    }
    if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'state') {
      const room = requireRoom(parts[2].toUpperCase(), res); if (!room) return;
      const token = url.searchParams.get('token');
      if (!member(room, token)) return json(res, 401, { error: 'Phiên tham gia không hợp lệ.' });
      return json(res, 200, { room: publicRoom(room) });
    }
    if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'events') {
      const room = requireRoom(parts[2].toUpperCase(), res); if (!room) return;
      const token = url.searchParams.get('token');
      if (!member(room, token)) return json(res, 401, { error: 'Phiên tham gia không hợp lệ.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'sync', room: publicRoom(room) })}\n\n`);
      room.clients.add(res);
      req.on('close', () => room.clients.delete(res));
      return;
    }
    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'actions') {
      const room = requireRoom(parts[2].toUpperCase(), res); if (!room) return;
      const body = await readBody(req);
      const user = member(room, body.token);
      if (!user) return json(res, 401, { error: 'Phiên tham gia không hợp lệ.' });
      if (room.ended) return json(res, 409, { error: 'Trận đấu đã kết thúc.' });
      if (body.kind === 'select') {
        const turn = currentTurn(room);
        if (!turn) return json(res, 409, { error: 'Hiệp này đã hoàn thành.' });
        if (user.role !== turn.controller) return json(res, 403, { error: 'Chưa tới lượt thao tác của bạn.' });
        if (body.type !== turn.type || typeof body.itemName !== 'string' || !body.itemName.trim()) return json(res, 400, { error: 'Lựa chọn không hợp lệ.' });
        const selectionId = body.type === 'champ'
          ? `champ:${body.championGroup || ''}:${body.itemName}`
          : `spell:${body.itemName}`;
        if (room.events.some(event => event.kind === 'select' && event.selectionId === selectionId && (event.round === room.round || event.isPick))) return json(res, 409, { error: 'Tướng/phép này đã được chọn hoặc cấm.' });
        const pick = isPickStep(room);
        advanceTurn(room, { kind: 'select', itemName: body.itemName, itemType: body.type, championGroup: body.championGroup || null, selectionId, round: room.round, isPick: pick });
        return json(res, 200, { ok: true });
      }
      if (body.kind === 'set-champion-group') {
        const turn = currentTurn(room);
        const groups = ['RP', 'CP', 'XP', 'SP', 'UR', 'SSR', 'SR', 'R'];
        if (!turn || turn.type !== 'champ' || user.role !== turn.controller) return json(res, 403, { error: 'Bạn không thể đổi mục ở lượt này.' });
        if (!groups.includes(body.group)) return json(res, 400, { error: 'Mục tướng không hợp lệ.' });
        room.activeChampionGroup = body.group;
        addEvent(room, { kind: 'set-champion-group', group: body.group });
        return json(res, 200, { ok: true });
      }
      if (body.kind === 'next-round') {
        if (user.role !== 'host') return json(res, 403, { error: 'Chỉ host có thể mở hiệp tiếp theo.' });
        if (currentTurn(room)) return json(res, 409, { error: 'Hiệp hiện tại chưa hoàn thành.' });
        room.round++; room.step = 0;
        scheduleTurn(room);
        addEvent(room, { kind: 'next-round' });
        return json(res, 200, { ok: true });
      }
      if (body.kind === 'end-match') {
        if (user.role !== 'host') return json(res, 403, { error: 'Chỉ host có thể kết thúc trận đấu.' });
        room.ended = true;
        if (room.turnTimer) clearTimeout(room.turnTimer);
        room.turnTimer = null;
        room.deadline = null;
        addEvent(room, { kind: 'match-ended' });
        return json(res, 200, createRoom());
      }
      return json(res, 400, { error: 'Thao tác không hợp lệ.' });
    }
    json(res, 404, { error: 'Không tìm thấy.' });
  } catch (error) {
    json(res, 500, { error: error.message || 'Lỗi máy chủ.' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter(item => item && item.family === 'IPv4' && !item.internal).map(item => item.address);
  console.log(`Draft room is running at http://localhost:${PORT}`);
  addresses.forEach(ip => console.log(`Share on the same Wi-Fi: http://${ip}:${PORT}`));
});

module.exports = server;
