import { randomBytes, randomInt } from "node:crypto";
import {
  acceptOffer,
  applyBankerOffer,
  applyNegotiationResponse,
  calculateBankerOffer,
  choosePersonalCase,
  createGame,
  defaultGameConfig,
  openCase,
  rejectOffer,
  requestNegotiation as requestOfferNegotiation,
  respondToNegotiation as respondToOfferNegotiation,
  submitOffer,
  validateGameConfig
} from "@deal-go-legend/game-core";
import type { BankerDifficulty, BankerPersonality, GameConfig, GameError, GameMode, GameState, Money, PublicPlayerState, Role, RoomRules, RoundPlayerScore, RoundRecord } from "@deal-go-legend/shared";
import type { RoomRecord, RoomStore } from "./room-store.js";
import { emptySeries, publicPlayers, roomPublicState } from "./room-store.js";

const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export class ServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export function toGameError(error: unknown): GameError {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message };
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    typeof error.code === "string" &&
    typeof error.message === "string"
  ) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { code: "INVALID_ACTION", message: error.message };
  }
  return { code: "UNKNOWN", message: "发生未知错误" };
}

function id(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function token(): string {
  return randomBytes(24).toString("hex");
}

function makeCode(): string {
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    code += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
  }
  return code;
}

function touch(room: RoomRecord): void {
  room.updatedAt = Date.now();
  room.version += 1;
  if (room.game) {
    room.game.publicState.version = room.version;
  }
}

function opposite(role: Role): Role {
  return role === "contestant" ? "banker" : "contestant";
}

function assignRole(room: RoomRecord, playerId: string, role: Role): void {
  const player = room.players.find((entry) => entry.id === playerId) ?? fail("PLAYER_NOT_FOUND", "玩家不存在");
  const taken = room.players.find((entry) => entry.id !== playerId && entry.role === role);
  if (taken) {
    fail("ROLE_TAKEN", "该角色已被占用");
  }
  player.role = role;
  player.ready = false;
}

function fail(code: string, message: string): never {
  throw new ServiceError(code, message);
}

function playerBySocket(room: RoomRecord, socketId: string) {
  return room.players.find((player) => player.socketId === socketId && player.connected);
}

function playerTotal(seriesScores: RoundPlayerScore[], playerId: string): Money {
  return seriesScores.find((score) => score.playerId === playerId)?.totalScoreAfterRound ?? 0;
}

function roundScores(endingType: "DEAL" | "CASE_VALUE", bankerOffer: Money, personalCaseValue: Money): { contestantScore: Money; bankerScore: Money } {
  const contestantProfit = endingType === "DEAL" ? bankerOffer - personalCaseValue : personalCaseValue - bankerOffer;
  return {
    contestantScore: Math.max(0, contestantProfit),
    bankerScore: Math.max(0, -contestantProfit)
  };
}

function configForRoom(rules?: RoomRules): GameConfig {
  const config: GameConfig = {
    ...defaultGameConfig,
    caseCount: rules?.prizeValues.length ?? defaultGameConfig.caseCount,
    prizeValues: [...(rules?.prizeValues ?? defaultGameConfig.prizeValues)],
    casesPerRound: [...(rules?.casesPerRound ?? defaultGameConfig.casesPerRound)],
    negotiationLimit: rules?.negotiationLimit ?? defaultGameConfig.negotiationLimit,
    autoSwapRoles: rules?.autoSwapRoles ?? defaultGameConfig.autoSwapRoles
  };
  validateGameConfig(config);
  return config;
}

export class RoomService {
  constructor(private readonly store: RoomStore) {}

  createRoom(
    nickname: string,
    socketId: string,
    preferredRole?: Role,
    mode: GameMode = "TWO_PLAYER",
    bankerDifficulty: BankerDifficulty = "normal",
    bankerPersonality: BankerPersonality = "showman",
    targetScoreDiff: Money | null = null,
    rules?: RoomRules
  ): { room: RoomRecord; playerId: string; token: string; state: GameState } {
    let code = makeCode();
    while (this.store.get(code)) {
      code = makeCode();
    }
    const playerId = id("player");
    const playerToken = token();
    const role = mode === "SINGLE_PLAYER" ? "contestant" : preferredRole ?? null;
    const gameConfig = configForRoom(rules);
    const room: RoomRecord = {
      code,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      version: 1,
      mode,
      singlePlayerConfig:
        mode === "SINGLE_PLAYER"
          ? {
              bankerDifficulty,
              bankerPersonality
            }
          : null,
      gameConfig,
      series: emptySeries(targetScoreDiff),
      gameResultRecorded: false,
      players: [
        {
          id: playerId,
          token: playerToken,
          nickname,
          role,
          ready: false,
          connected: true,
          socketId,
          lastSeenAt: Date.now()
        }
      ],
      game: null,
      processedActionIds: new Set()
    };
    this.store.set(room);
    return { room, playerId, token: playerToken, state: roomPublicState(room, playerId) };
  }

  joinRoom(code: string, nickname: string, socketId: string, providedToken?: string, preferredRole?: Role): { room: RoomRecord; playerId: string; token: string; state: GameState } {
    const room = this.store.get(code) ?? fail("ROOM_NOT_FOUND", "房间不存在");
    const existing = providedToken ? room.players.find((player) => player.token === providedToken) : undefined;
    if (existing) {
      existing.connected = true;
      existing.socketId = socketId;
      existing.nickname = nickname;
      existing.lastSeenAt = Date.now();
      touch(room);
      return { room, playerId: existing.id, token: existing.token, state: roomPublicState(room, existing.id) };
    }
    if (room.players.length >= 2) {
      fail("ROOM_FULL", "房间已满");
    }
    if (room.mode === "SINGLE_PLAYER") {
      fail("ROOM_FULL", "单人模式房间不接受第二名玩家");
    }
    const occupiedRole = room.players[0]?.role ?? null;
    const role = preferredRole ?? (occupiedRole ? opposite(occupiedRole) : null);
    if (role && room.players.some((player) => player.role === role)) {
      fail("ROLE_TAKEN", "该角色已被占用");
    }
    const playerId = id("player");
    const playerToken = token();
    room.players.push({
      id: playerId,
      token: playerToken,
      nickname,
      role,
      ready: false,
      connected: true,
      socketId,
      lastSeenAt: Date.now()
    });
    touch(room);
    return { room, playerId, token: playerToken, state: roomPublicState(room, playerId) };
  }

  reconnect(code: string, playerId: string, playerToken: string, socketId: string): { room: RoomRecord; state: GameState } {
    const room = this.store.get(code) ?? fail("ROOM_NOT_FOUND", "房间不存在");
    const player = room.players.find((entry) => entry.id === playerId && entry.token === playerToken) ?? fail("TOKEN_MISMATCH", "身份恢复失败");
    for (const entry of room.players) {
      if (entry.id !== playerId && entry.socketId === socketId) {
        entry.connected = false;
        entry.socketId = null;
        entry.lastSeenAt = Date.now();
      }
    }
    const duplicate = room.players.find((entry) => entry.id === playerId && entry.socketId && entry.socketId !== socketId);
    if (duplicate) {
      duplicate.socketId = socketId;
    }
    player.connected = true;
    player.socketId = socketId;
    player.lastSeenAt = Date.now();
    touch(room);
    return { room, state: roomPublicState(room, playerId) };
  }

  disconnect(socketId: string): RoomRecord | null {
    for (const room of this.store.list()) {
      const player = playerBySocket(room, socketId);
      if (player) {
        player.connected = false;
        player.socketId = null;
        player.lastSeenAt = Date.now();
        touch(room);
        return room;
      }
    }
    return null;
  }

  leave(socketId: string): RoomRecord | null {
    for (const room of this.store.list()) {
      const player = playerBySocket(room, socketId);
      if (player) {
        player.connected = false;
        player.socketId = null;
        player.lastSeenAt = 0;
        player.ready = false;
        touch(room);
        return room;
      }
    }
    return null;
  }

  selectRole(socketId: string, actionId: string, role: Role): { room: RoomRecord; state: GameState } {
    const { room, player } = this.requirePlayer(socketId);
    this.ensureAction(room, actionId);
    if (room.game) fail("GAME_STARTED", "游戏已经开始，不能更换角色");
    assignRole(room, player.id, role);
    touch(room);
    return { room, state: roomPublicState(room, player.id) };
  }

  randomizeRoles(socketId: string, actionId: string): { room: RoomRecord; state: GameState } {
    const { room, player } = this.requirePlayer(socketId);
    this.ensureAction(room, actionId);
    if (room.mode === "SINGLE_PLAYER") fail("INVALID_MODE", "单人模式不需要随机分配角色");
    if (room.players.length !== 2) fail("NEED_TWO_PLAYERS", "需要两名玩家才能随机分配角色");
    const firstContestant = randomInt(2) === 0;
    const first = room.players[0] ?? fail("PLAYER_NOT_FOUND", "玩家不存在");
    const second = room.players[1] ?? fail("PLAYER_NOT_FOUND", "玩家不存在");
    first.role = firstContestant ? "contestant" : "banker";
    second.role = firstContestant ? "banker" : "contestant";
    first.ready = false;
    second.ready = false;
    touch(room);
    return { room, state: roomPublicState(room, player.id) };
  }

  setReady(socketId: string, actionId: string, ready: boolean): { room: RoomRecord; state: GameState } {
    const { room, player } = this.requirePlayer(socketId);
    this.ensureAction(room, actionId);
    if (!player.role) fail("ROLE_REQUIRED", "请先选择角色");
    player.ready = ready;
    touch(room);
    return { room, state: roomPublicState(room, player.id) };
  }

  startGame(socketId: string, actionId: string): { room: RoomRecord; state: GameState } {
    const { room, player } = this.requirePlayer(socketId);
    this.ensureAction(room, actionId);
    if (room.mode === "TWO_PLAYER" && room.players.length !== 2) fail("NEED_TWO_PLAYERS", "需要两名玩家才能开始");
    if (room.mode === "SINGLE_PLAYER" && room.players.length !== 1) fail("INVALID_MODE", "单人模式只能有一名玩家");
    if (room.series.seriesOver) fail("SERIES_OVER", "系列赛已经结束，不能开始新一局");
    if (room.game) fail("GAME_ALREADY_STARTED", "当前已经有一局进行中");
    if (!room.players.every((entry) => entry.role)) fail("ROLE_REQUIRED", "需要先确定角色");
    if (!room.players.every((entry) => entry.ready)) fail("READY_REQUIRED", "准备后才能开始");
    const players: PublicPlayerState[] = publicPlayers(room);
    room.game = createGame(room.code, players, room.gameConfig, undefined, room.mode, room.singlePlayerConfig);
    room.gameResultRecorded = false;
    touch(room);
    return { room, state: roomPublicState(room, player.id) };
  }

  choosePersonalCase(socketId: string, actionId: string, caseNumber: number): { room: RoomRecord; state: GameState } {
    return this.applyGameAction(socketId, actionId, (game, playerId, config) => choosePersonalCase(game, playerId, caseNumber, config));
  }

  openCase(socketId: string, actionId: string, caseNumber: number): { room: RoomRecord; state: GameState } {
    return this.applyGameAction(socketId, actionId, (game, playerId, config) => openCase(game, playerId, caseNumber, config));
  }

  submitOffer(socketId: string, actionId: string, amount: number): { room: RoomRecord; state: GameState } {
    const { room } = this.requirePlayer(socketId);
    if (room.mode === "SINGLE_PLAYER") fail("INVALID_MODE", "单人模式由电脑银行家自动报价");
    return this.applyGameAction(socketId, actionId, (game, playerId) => submitOffer(game, playerId, amount));
  }

  acceptOffer(socketId: string, actionId: string): { room: RoomRecord; state: GameState } {
    return this.applyGameAction(socketId, actionId, (game, playerId) => acceptOffer(game, playerId));
  }

  rejectOffer(socketId: string, actionId: string): { room: RoomRecord; state: GameState } {
    return this.applyGameAction(socketId, actionId, (game, playerId, config) => rejectOffer(game, playerId, config));
  }

  requestNegotiation(socketId: string, actionId: string, amount: number): { room: RoomRecord; state: GameState } {
    return this.applyGameAction(socketId, actionId, (game, playerId) => requestOfferNegotiation(game, playerId, amount));
  }

  respondToNegotiation(socketId: string, actionId: string, accepted: boolean): { room: RoomRecord; state: GameState } {
    const { room } = this.requirePlayer(socketId);
    if (room.mode === "SINGLE_PLAYER") fail("INVALID_MODE", "单人模式由电脑银行家自动回应讨价还价");
    return this.applyGameAction(socketId, actionId, (game, playerId, config) =>
      respondToOfferNegotiation(game, playerId, accepted, config)
    );
  }

  rematch(socketId: string, actionId: string, _mode: "keep" | "swap" | "random"): { room: RoomRecord; state: GameState } {
    const { room, player } = this.requirePlayer(socketId);
    this.ensureAction(room, actionId);
    if (!room.game || room.game.publicState.phase !== "GAME_OVER") fail("NOT_GAME_OVER", "本局尚未结束");
    if (room.series.seriesOver) fail("SERIES_OVER", "系列赛已经结束，不能再来一局");
    const previousContestantId = room.game.publicState.players.find((entry) => entry.role === "contestant")?.id ?? null;
    player.ready = true;
    const allReady = room.players.every((entry) => entry.ready);
    if (!allReady) {
      touch(room);
      return { room, state: roomPublicState(room, player.id) };
    }
    if (room.mode === "TWO_PLAYER" && room.players.length === 2 && room.gameConfig.autoSwapRoles) {
      const first = room.players[0] ?? fail("PLAYER_NOT_FOUND", "玩家不存在");
      const second = room.players[1] ?? fail("PLAYER_NOT_FOUND", "玩家不存在");
      if (previousContestantId === first.id) {
        first.role = "banker";
        second.role = "contestant";
      } else if (previousContestantId === second.id) {
        first.role = "contestant";
        second.role = "banker";
      } else {
        const firstRole = first.role;
        first.role = firstRole === "contestant" ? "banker" : "contestant";
        second.role = first.role === "contestant" ? "banker" : "contestant";
      }
    }
    if (room.mode === "SINGLE_PLAYER") {
      const first = room.players[0] ?? fail("PLAYER_NOT_FOUND", "玩家不存在");
      first.role = "contestant";
    }
    for (const entry of room.players) {
      entry.ready = true;
    }
    const players: PublicPlayerState[] = publicPlayers(room);
    room.game = createGame(room.code, players, room.gameConfig, undefined, room.mode, room.singlePlayerConfig);
    room.gameResultRecorded = false;
    touch(room);
    return { room, state: roomPublicState(room, player.id) };
  }

  cleanup(): string[] {
    const removed: string[] = [];
    const now = Date.now();
    for (const room of this.store.list()) {
      const inactiveForMs = now - room.updatedAt;
      const roomExpired = inactiveForMs > defaultGameConfig.roomExpirationMinutes * 60_000;
      const allPastGrace = room.players.every((player) => player.connected || now - player.lastSeenAt > defaultGameConfig.reconnectGracePeriodSeconds * 1000);
      if (roomExpired && allPastGrace) {
        this.store.delete(room.code);
        removed.push(room.code);
      }
    }
    return removed;
  }

  private applyGameAction(
    socketId: string,
    actionId: string,
    action: (game: NonNullable<RoomRecord["game"]>, playerId: string, config: GameConfig) => NonNullable<RoomRecord["game"]>
  ): { room: RoomRecord; state: GameState } {
    const { room, player } = this.requirePlayer(socketId);
    this.ensureAction(room, actionId);
    if (room.mode === "TWO_PLAYER" && !room.players.every((entry) => entry.connected)) fail("PLAYER_OFFLINE", "对方暂时离线，正在等待重新连接……");
    if (!room.game) fail("GAME_NOT_STARTED", "游戏尚未开始");
    room.game = action(room.game, player.id, room.gameConfig);
    this.applyComputerOfferIfNeeded(room);
    this.applyComputerNegotiationIfNeeded(room);
    this.recordCompletedGameIfNeeded(room);
    touch(room);
    return { room, state: roomPublicState(room, player.id) };
  }

  private recordCompletedGameIfNeeded(room: RoomRecord): void {
    if (!room.game || room.gameResultRecorded || room.game.publicState.phase !== "GAME_OVER") {
      return;
    }
    const state = room.game.publicState;
    if (!state.endingType || state.personalCaseValue === undefined) {
      return;
    }
    const contestant = state.players.find((entry) => entry.role === "contestant") ?? fail("PLAYER_NOT_FOUND", "参赛者不存在");
    const banker = state.players.find((entry) => entry.role === "banker");
    const bankerPlayerId = banker?.id ?? "computer-banker";
    const bankerNickname = banker?.nickname ?? "电脑银行家";
    const bankerOffer = state.endingType === "DEAL" ? state.finalPayout ?? 0 : state.offerHistory[state.offerHistory.length - 1]?.amount ?? 0;
    const { contestantScore, bankerScore } = roundScores(state.endingType, bankerOffer, state.personalCaseValue);
    const previousScores = room.series.totalScores;
    const contestantTotal = playerTotal(previousScores, contestant.id) + contestantScore;
    const bankerTotal = playerTotal(previousScores, bankerPlayerId) + bankerScore;
    const roundNumber = room.series.roundRecords.length + 1;
    const nextScores: RoundPlayerScore[] = [
      ...previousScores.filter((score) => score.playerId !== contestant.id && score.playerId !== bankerPlayerId),
      {
        playerId: contestant.id,
        nickname: contestant.nickname,
        role: "contestant",
        score: contestantScore,
        totalScoreAfterRound: contestantTotal
      },
      {
        playerId: bankerPlayerId,
        nickname: bankerNickname,
        role: "banker",
        score: bankerScore,
        totalScoreAfterRound: bankerTotal
      }
    ];
    const firstParticipant = room.players[0];
    const secondParticipant = room.mode === "SINGLE_PLAYER" ? { id: bankerPlayerId, nickname: bankerNickname } : room.players[1];
    const totalScoreDiff =
      firstParticipant && secondParticipant ? playerTotal(nextScores, firstParticipant.id) - playerTotal(nextScores, secondParticipant.id) : contestantTotal - bankerTotal;
    const roundRecord: RoundRecord = {
      roundNumber,
      endedAt: Date.now(),
      endingType: state.endingType,
      contestantPlayerId: contestant.id,
      bankerPlayerId,
      contestantNickname: contestant.nickname,
      bankerNickname,
      bankerOffer,
      personalCaseValue: state.personalCaseValue,
      contestantScore,
      bankerScore,
      roundScoreDiff: contestantScore - bankerScore,
      totalScoreDiffAfterRound: totalScoreDiff,
      playerScores: nextScores.filter((score) => score.playerId === contestant.id || score.playerId === bankerPlayerId)
    };
    const target = room.series.targetScoreDiff;
    const seriesOver = target !== null && Math.abs(totalScoreDiff) >= target;
    const winner =
      seriesOver && firstParticipant && secondParticipant
        ? totalScoreDiff >= 0
          ? firstParticipant
          : secondParticipant
        : null;
    room.series = {
      ...room.series,
      totalScores: nextScores,
      totalScoreDiff,
      roundRecords: [...room.series.roundRecords, roundRecord],
      seriesOver,
      winnerPlayerId: winner?.id ?? null,
      winnerNickname: winner?.nickname ?? null
    };
    room.gameResultRecorded = true;
    for (const entry of room.players) {
      entry.ready = false;
    }
  }

  private secureRng(): number {
    return randomInt(0, 1_000_001) / 1_000_000;
  }

  private applyComputerOfferIfNeeded(room: RoomRecord): void {
    if (room.mode !== "SINGLE_PLAYER" || !room.game || room.game.publicState.phase !== "WAITING_FOR_BANKER_OFFER") {
      return;
    }
    const singlePlayerConfig = room.singlePlayerConfig ?? {
      bankerDifficulty: "normal" as const,
      bankerPersonality: "showman" as const
    };
    const publicState = room.game.publicState;
    const offer = calculateBankerOffer({
      state: {
        remainingPrizeCents: publicState.remainingPrizeValues,
        offerIndex: publicState.offerHistory.length,
        previousOfferCents: publicState.offerHistory[publicState.offerHistory.length - 1]?.amount ?? null,
        offerHistoryCents: publicState.offerHistory.map((record) => record.amount),
        rejectionCount: publicState.rejectionCount,
        highestRejectedOfferRatio: publicState.highestRejectedOfferRatio
      },
      difficulty: singlePlayerConfig.bankerDifficulty,
      personality: singlePlayerConfig.bankerPersonality,
      rng: () => this.secureRng()
    });
    room.game = applyBankerOffer(room.game, offer.offerCents, offer.message);
  }

  private applyComputerNegotiationIfNeeded(room: RoomRecord): void {
    if (
      room.mode !== "SINGLE_PLAYER" ||
      !room.game ||
      room.game.publicState.phase !== "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE" ||
      !room.game.publicState.pendingNegotiation
    ) {
      return;
    }
    const difficulty = room.singlePlayerConfig?.bankerDifficulty ?? "normal";
    const personality = room.singlePlayerConfig?.bankerPersonality ?? "showman";
    const increaseLimits: Record<BankerDifficulty, number> = {
      easy: 1.35,
      normal: 1.22,
      hard: 1.12,
      ruthless: 1.05
    };
    const personalityAdjustment: Record<BankerPersonality, number> = {
      rational: 0,
      showman: 0.03,
      adaptive: Math.min(0.04, room.game.publicState.rejectionCount * 0.01)
    };
    const pending = room.game.publicState.pendingNegotiation;
    const remaining = room.game.publicState.remainingPrizeValues;
    const expected = remaining.length > 0 ? remaining.reduce((sum, value) => sum + value, 0) / remaining.length : 0;
    const maximumAccepted = Math.floor(
      Math.min(expected, pending.originalOffer * (increaseLimits[difficulty] + personalityAdjustment[personality]))
    );
    room.game = applyNegotiationResponse(room.game, pending.requestedAmount <= maximumAccepted, room.gameConfig);
  }

  private requirePlayer(socketId: string): { room: RoomRecord; player: RoomRecord["players"][number] } {
    for (const room of this.store.list()) {
      const player = playerBySocket(room, socketId);
      if (player) {
        return { room, player };
      }
    }
    fail("PLAYER_NOT_FOUND", "未找到当前玩家连接");
  }

  private ensureAction(room: RoomRecord, actionId: string): void {
    if (room.processedActionIds.has(actionId)) {
      fail("DUPLICATE_ACTION", "该操作已处理，请勿重复提交");
    }
    room.processedActionIds.add(actionId);
    if (room.processedActionIds.size > 500) {
      const first = room.processedActionIds.values().next().value as string | undefined;
      if (first) room.processedActionIds.delete(first);
    }
  }
}
