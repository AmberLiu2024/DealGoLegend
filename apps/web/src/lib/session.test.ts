import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSession, saveSession, type StoredSession } from "./session";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("room session storage", () => {
  const sharedLocalStorage = new MemoryStorage();

  beforeEach(() => {
    sharedLocalStorage.clear();
    vi.stubGlobal("localStorage", sharedLocalStorage);
    vi.stubGlobal("sessionStorage", new MemoryStorage());
  });

  it("keeps two players in the same room isolated between browser tabs", () => {
    const firstTabStorage = new MemoryStorage();
    const secondTabStorage = new MemoryStorage();
    const firstPlayer: StoredSession = { roomCode: "ABC234", playerId: "player_first", token: "first-token" };
    const secondPlayer: StoredSession = { roomCode: "ABC234", playerId: "player_second", token: "second-token" };

    vi.stubGlobal("sessionStorage", firstTabStorage);
    saveSession(firstPlayer);
    vi.stubGlobal("sessionStorage", secondTabStorage);
    saveSession(secondPlayer);

    vi.stubGlobal("sessionStorage", firstTabStorage);
    expect(loadSession("ABC234")).toEqual(firstPlayer);
    vi.stubGlobal("sessionStorage", secondTabStorage);
    expect(loadSession("ABC234")).toEqual(secondPlayer);
  });

  it("keeps the player identity after a refresh in the same tab", () => {
    const player: StoredSession = { roomCode: "ABC234", playerId: "player_first", token: "refresh-token" };
    saveSession(player);
    expect(loadSession("abc234")).toEqual(player);
  });
});
