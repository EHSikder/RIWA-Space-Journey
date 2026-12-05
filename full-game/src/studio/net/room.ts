/**
 * Joining a LAN room (docs/03 §7). Operations go up with POST and come back to everyone, in one order, over
 * Server-Sent Events (scripts/roomServer.ts). Nothing is applied until the server has ordered it, so every
 * screen replays the same log. A dropped connection retries and resumes after the last operation seen.
 */
export type RoomStatus = 'connecting' | 'open' | 'retrying';

export interface RoomLink {
  code: string;
  send: (op: object) => void;
  close: () => void;
}

export interface RoomSummary {
  code: string;
  scenario: string;
  difficulty: string;
  players: string[];
  flights: { name: string; total: number; rank: string; outcome: string; team: string[] }[];
  online: number;
  touched: number;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newRoomCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

export function joinRoom(code: string, onOp: (op: unknown, seq: number) => void, onStatus: (s: RoomStatus) => void): RoomLink {
  let last = 0;
  let closed = false;
  let es: EventSource | null = null;
  const open = () => {
    if (closed) return;
    onStatus('connecting');
    es = new EventSource(`/api/room/${code}/events?from=${last}`);
    es.onopen = () => onStatus('open');
    es.onmessage = (e) => {
      const { seq, op } = JSON.parse(e.data) as { seq: number; op: unknown };
      if (seq <= last) return;
      last = seq;
      onOp(op, seq);
    };
    es.onerror = () => {
      es?.close();
      onStatus('retrying');
      setTimeout(open, 1500);
    };
  };
  open();
  return {
    code,
    send: (op) => {
      fetch(`/api/room/${code}/op`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(op) })
        .catch(() => onStatus('retrying'));
    },
    close: () => {
      closed = true;
      es?.close();
    },
  };
}

/** This computer's LAN addresses, so the host can show teammates where to connect. */
export async function lanAddresses(): Promise<string[]> {
  try {
    const r = await fetch('/api/info');
    const all = r.ok ? ((await r.json()) as { addresses: string[] }).addresses : [];
    // home and school Wi-Fi first (192.168.x, 10.x); 172.16–31.x is often a virtual adapter
    const rank = (a: string) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
    return [...all].sort((a, b) => rank(a) - rank(b));
  } catch {
    return [];
  }
}

export async function listRooms(): Promise<RoomSummary[]> {
  try {
    const r = await fetch('/api/rooms');
    return r.ok ? ((await r.json()) as RoomSummary[]) : [];
  } catch {
    return [];
  }
}
