/**
 * The LAN room server for team play (docs/03 §7), built into the Vite dev and preview servers: no extra
 * dependencies, no internet. Each room keeps an ordered log of operations; clients add operations with POST and
 * receive the log, then every new operation, over Server-Sent Events. The server never interprets the game:
 * every client applies the same log through the same reducer, so all screens agree.
 *
 *   GET  /api/info                       this computer's LAN addresses (for the join link)
 *   GET  /api/rooms                      rooms and their results (the competitive leaderboard)
 *   GET  /api/room/:code/events?from=N   operations after N, then live (SSE)
 *   POST /api/room/:code/op              append an operation; answers { seq }
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { Plugin } from 'vite';

interface Room {
  code: string;
  ops: string[];
  clients: Set<ServerResponse>;
  touched: number;
}

type Op = {
  t?: string; scenario?: string; difficulty?: string; players?: { name?: string }[];
  name?: string; total?: number; rank?: string; outcome?: string; team?: string[];
  op?: { t?: string; player?: { name?: string } };
};

const rooms = new Map<string, Room>();
const MAX_OPS = 20_000;
const MAX_BODY = 512 * 1024;
const IDLE_MS = 12 * 3600 * 1000;

const roomOf = (code: string) => {
  let r = rooms.get(code);
  if (!r) {
    r = { code, ops: [], clients: new Set(), touched: Date.now() };
    rooms.set(code, r);
  }
  return r;
};

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** What the leaderboard shows of a room: its mission, its players and its flights. */
function summary(r: Room) {
  let scenario = '', difficulty = '';
  const players: string[] = [];
  const flights: { name: string; total: number; rank: string; outcome: string; team: string[] }[] = [];
  for (const raw of r.ops) {
    const op = JSON.parse(raw) as Op;
    if (op.t === 'setup') {
      scenario = op.scenario ?? '';
      difficulty = op.difficulty ?? '';
      // the host arrives with the setup, everyone else with a join
      for (const p of op.players ?? []) if (p.name) players.push(p.name);
    }
    if (op.t === 'team' && op.op?.t === 'join' && op.op.player?.name) players.push(op.op.player.name);
    if (op.t === 'score') flights.push({ name: op.name ?? '', total: op.total ?? 0, rank: op.rank ?? '', outcome: op.outcome ?? '', team: op.team ?? [] });
  }
  return { code: r.code, scenario, difficulty, players, flights, online: r.clients.size, touched: r.touched };
}

export function roomHandler(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const url = new URL(req.url ?? '/', 'http://local');
  if (!url.pathname.startsWith('/api/')) return next();
  const now = Date.now();
  for (const [code, r] of rooms) if (r.clients.size === 0 && now - r.touched > IDLE_MS) rooms.delete(code);

  if (url.pathname === '/api/info' && req.method === 'GET') {
    const addresses = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a!.address);
    return json(res, 200, { addresses });
  }
  if (url.pathname === '/api/rooms' && req.method === 'GET') return json(res, 200, [...rooms.values()].map(summary));

  const m = /^\/api\/room\/([A-Z0-9]{3,8})\/(events|op)$/.exec(url.pathname);
  if (!m) return json(res, 404, { error: 'unknown endpoint' });
  const room = roomOf(m[1]);

  if (m[2] === 'events' && req.method === 'GET') {
    const from = Math.max(0, Number(url.searchParams.get('from')) || 0);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    // the log so far, then live
    for (let seq = from + 1; seq <= room.ops.length; seq++) res.write(`data: {"seq":${seq},"op":${room.ops[seq - 1]}}\n\n`);
    room.clients.add(res);
    room.touched = now;
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => { clearInterval(ping); room.clients.delete(res); });
    return;
  }
  if (m[2] === 'op' && req.method === 'POST') {
    readBody(req).then((body) => {
      let op: unknown;
      try { op = JSON.parse(body); } catch { return json(res, 400, { error: 'not JSON' }); }
      if (!op || typeof op !== 'object') return json(res, 400, { error: 'not an operation' });
      if (room.ops.length >= MAX_OPS) return json(res, 409, { error: 'room log full' });
      const raw = JSON.stringify(op);
      room.ops.push(raw);
      room.touched = Date.now();
      const seq = room.ops.length;
      for (const c of room.clients) c.write(`data: {"seq":${seq},"op":${raw}}\n\n`);
      json(res, 200, { seq });
    }, () => json(res, 413, { error: 'operation too large' }));
    return;
  }
  json(res, 405, { error: 'method not allowed' });
}

export function roomServer(): Plugin {
  return {
    name: 'riwa-rooms',
    configureServer(server) { server.middlewares.use(roomHandler); },
    configurePreviewServer(server) { server.middlewares.use(roomHandler); },
  };
}
