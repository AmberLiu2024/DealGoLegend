export interface StoredSession {
  roomCode: string;
  playerId: string;
  token: string;
}

function key(roomCode: string): string {
  return `deal-go-legend:${roomCode.toUpperCase()}:session`;
}

export function saveSession(session: StoredSession): void {
  const storageKey = key(session.roomCode);
  sessionStorage.setItem(storageKey, JSON.stringify(session));
  localStorage.removeItem(storageKey);
}

export function loadSession(roomCode: string): StoredSession | null {
  const storageKey = key(roomCode);
  const sessionValue = sessionStorage.getItem(storageKey);
  const raw = sessionValue ?? localStorage.getItem(storageKey);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as StoredSession;
    if (!sessionValue) {
      sessionStorage.setItem(storageKey, raw);
    }
    return session;
  } catch {
    return null;
  }
}

export function clearSession(roomCode: string): void {
  const storageKey = key(roomCode);
  sessionStorage.removeItem(storageKey);
  localStorage.removeItem(storageKey);
}
