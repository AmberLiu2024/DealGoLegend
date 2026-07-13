export interface StoredSession {
  roomCode: string;
  playerId: string;
  token: string;
}

function key(roomCode: string): string {
  return `deal-go-legend:${roomCode.toUpperCase()}:session`;
}

export function saveSession(session: StoredSession): void {
  localStorage.setItem(key(session.roomCode), JSON.stringify(session));
}

export function loadSession(roomCode: string): StoredSession | null {
  const raw = localStorage.getItem(key(roomCode));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export function clearSession(roomCode: string): void {
  localStorage.removeItem(key(roomCode));
}
