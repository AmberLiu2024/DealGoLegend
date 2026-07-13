import type { CoreGame } from "@deal-go-legend/game-core";
import type { GameConfig, GameMode, GameState, PublicPlayerState, Role, SeriesState, SinglePlayerConfig } from "@deal-go-legend/shared";

export interface PlayerRecord {
  id: string;
  token: string;
  nickname: string;
  role: Role | null;
  ready: boolean;
  connected: boolean;
  socketId: string | null;
  lastSeenAt: number;
}

export interface RoomRecord {
  code: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  mode: GameMode;
  singlePlayerConfig: SinglePlayerConfig | null;
  gameConfig: GameConfig;
  series: SeriesState;
  gameResultRecorded: boolean;
  players: PlayerRecord[];
  game: CoreGame | null;
  processedActionIds: Set<string>;
}

export interface RoomStore {
  get(code: string): RoomRecord | undefined;
  set(room: RoomRecord): void;
  delete(code: string): void;
  list(): RoomRecord[];
}

export class MemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, RoomRecord>();

  get(code: string): RoomRecord | undefined {
    return this.rooms.get(code);
  }

  set(room: RoomRecord): void {
    this.rooms.set(room.code, room);
  }

  delete(code: string): void {
    this.rooms.delete(code);
  }

  list(): RoomRecord[] {
    return [...this.rooms.values()];
  }
}

export class RedisRoomStorePlaceholder implements RoomStore {
  get(): RoomRecord | undefined {
    throw new Error("RedisRoomStore is reserved for multi-instance deployment and not implemented in the MVP.");
  }
  set(): void {
    throw new Error("RedisRoomStore is reserved for multi-instance deployment and not implemented in the MVP.");
  }
  delete(): void {
    throw new Error("RedisRoomStore is reserved for multi-instance deployment and not implemented in the MVP.");
  }
  list(): RoomRecord[] {
    throw new Error("RedisRoomStore is reserved for multi-instance deployment and not implemented in the MVP.");
  }
}

export function publicPlayers(room: RoomRecord, viewerId?: string): PublicPlayerState[] {
  return room.players.map((player) => ({
    id: player.id,
    nickname: player.nickname,
    role: player.role,
    ready: player.ready,
    connected: player.connected,
    ...(player.id === viewerId ? { isYou: true } : {})
  }));
}

export function emptySeries(targetScoreDiff: number | null): SeriesState {
  return {
    targetScoreDiff,
    totalScoreDiff: 0,
    totalScores: [],
    roundRecords: [],
    seriesOver: false,
    winnerPlayerId: null,
    winnerNickname: null
  };
}

export function roomPublicState(room: RoomRecord, viewerId?: string): GameState {
  if (room.game) {
    return {
      ...room.game.publicState,
      version: room.version,
      players: publicPlayers(room, viewerId),
      series: room.series
    };
  }
  const phase = room.players.some((player) => player.role === null) ? "ROLE_SELECTION" : room.players.every((player) => player.ready) ? "READY" : "LOBBY";
  return {
    roomCode: room.code,
    version: room.version,
    mode: room.mode,
    singlePlayerConfig: room.singlePlayerConfig,
    rules: {
      prizeValues: [...room.gameConfig.prizeValues],
      casesPerRound: [...room.gameConfig.casesPerRound],
      negotiationLimit: room.gameConfig.negotiationLimit,
      autoSwapRoles: room.gameConfig.autoSwapRoles
    },
    phase,
    roundIndex: 0,
    casesToOpenThisRound: 0,
    casesOpenedThisRound: 0,
    personalCaseNumber: null,
    openedCases: [],
    unopenedCaseNumbers: [],
    remainingPrizeValues: [],
    currentOffer: null,
    currentBankerMessage: null,
    offerHistory: [],
    negotiationsUsed: 0,
    pendingNegotiation: null,
    negotiationHistory: [],
    rejectionCount: 0,
    highestRejectedOfferRatio: 0,
    finalPayout: null,
    endingType: null,
    players: publicPlayers(room, viewerId),
    series: room.series
  };
}
