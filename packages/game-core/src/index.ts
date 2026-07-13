import { randomInt } from "node:crypto";
import { MAX_OFFER_CENTS } from "@deal-go-legend/shared";
import type {
  GameConfig,
  GameState,
  Money,
  PublicCaseValue,
  PublicOpenedCase,
  PublicPlayerState,
  Role,
  GameMode,
  SinglePlayerConfig
} from "@deal-go-legend/shared";
import { defaultGameConfig, validateGameConfig } from "./config.js";

export { DEFAULT_CASES_PER_ROUND, DEFAULT_PRIZE_VALUES, defaultGameConfig, validateGameConfig } from "./config.js";

export interface PrivateGameState {
  caseValues: Record<number, Money>;
}

export interface CoreGame {
  publicState: GameState;
  privateState: PrivateGameState;
}

function error(message: string): never {
  throw new Error(message);
}

function assertRole(players: PublicPlayerState[], playerId: string, role: Role): void {
  const player = players.find((entry) => entry.id === playerId);
  if (!player || player.role !== role) {
    error(role === "contestant" ? "只有参赛者可以执行此操作" : "只有银行家可以执行此操作");
  }
}

function assertPhase(state: GameState, phase: GameState["phase"]): void {
  if (state.phase !== phase) {
    error(`当前阶段不能执行此操作：${state.phase}`);
  }
}

function roundTarget(config: GameConfig, roundIndex: number, nonPersonalUnopened: number): number {
  const configured = config.casesPerRound[roundIndex] ?? 1;
  return Math.max(1, Math.min(configured, Math.max(1, nonPersonalUnopened - 1)));
}

function sortedNumbers(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

function finalCaseValues(privateState: PrivateGameState): PublicCaseValue[] {
  return Object.entries(privateState.caseValues)
    .map(([caseNumber, value]) => ({ caseNumber: Number(caseNumber), value }))
    .sort((a, b) => a.caseNumber - b.caseNumber);
}

export function secureShuffle(values: Money[]): Money[] {
  const shuffled = [...values];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    const current = shuffled[index];
    const replacement = shuffled[swapIndex];
    if (current === undefined || replacement === undefined) {
      error("shuffle index out of bounds");
    }
    shuffled[index] = replacement;
    shuffled[swapIndex] = current;
  }
  return shuffled;
}

export function createGame(
  roomCode: string,
  players: PublicPlayerState[],
  config: GameConfig = defaultGameConfig,
  shuffledPrizeValues: Money[] = secureShuffle(config.prizeValues),
  mode: GameMode = "TWO_PLAYER",
  singlePlayerConfig: SinglePlayerConfig | null = null
): CoreGame {
  validateGameConfig(config);
  if (shuffledPrizeValues.length !== config.caseCount) {
    error("shuffledPrizeValues length must match case count");
  }
  const caseNumbers = sortedNumbers(config.caseCount);
  const caseValues: Record<number, Money> = {};
  for (const [index, caseNumber] of caseNumbers.entries()) {
    const value = shuffledPrizeValues[index];
    if (value === undefined) {
      error("missing prize value");
    }
    caseValues[caseNumber] = value;
  }

  return {
    privateState: { caseValues },
    publicState: {
      roomCode,
      version: 0,
      mode,
      singlePlayerConfig,
      rules: {
        prizeValues: [...config.prizeValues],
        casesPerRound: [...config.casesPerRound],
        negotiationLimit: config.negotiationLimit,
        autoSwapRoles: config.autoSwapRoles
      },
      phase: "CHOOSING_PERSONAL_CASE",
      roundIndex: 0,
      casesToOpenThisRound: config.casesPerRound[0] ?? 1,
      casesOpenedThisRound: 0,
      personalCaseNumber: null,
      openedCases: [],
      unopenedCaseNumbers: caseNumbers,
      remainingPrizeValues: [...config.prizeValues].sort((a, b) => a - b),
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
      players,
      series: {
        targetScoreDiff: null,
        totalScoreDiff: 0,
        totalScores: [],
        roundRecords: [],
        seriesOver: false,
        winnerPlayerId: null,
        winnerNickname: null
      }
    }
  };
}

export function choosePersonalCase(game: CoreGame, playerId: string, caseNumber: number, config: GameConfig = defaultGameConfig): CoreGame {
  assertPhase(game.publicState, "CHOOSING_PERSONAL_CASE");
  assertRole(game.publicState.players, playerId, "contestant");
  if (!game.publicState.unopenedCaseNumbers.includes(caseNumber)) {
    error("箱子编号无效");
  }
  const nonPersonalUnopened = game.publicState.unopenedCaseNumbers.length - 1;
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: "OPENING_CASES",
      personalCaseNumber: caseNumber,
      casesToOpenThisRound: roundTarget(config, 0, nonPersonalUnopened),
      casesOpenedThisRound: 0
    }
  };
}

export function openCase(game: CoreGame, playerId: string, caseNumber: number, config: GameConfig = defaultGameConfig): CoreGame {
  assertPhase(game.publicState, "OPENING_CASES");
  assertRole(game.publicState.players, playerId, "contestant");
  if (game.publicState.personalCaseNumber === caseNumber) {
    error("不能打开自己的箱子");
  }
  if (!game.publicState.unopenedCaseNumbers.includes(caseNumber)) {
    error("这个箱子已经打开或不存在");
  }
  if (game.publicState.casesOpenedThisRound >= game.publicState.casesToOpenThisRound) {
    error("本轮开箱数量已达上限");
  }
  const value = game.privateState.caseValues[caseNumber];
  if (value === undefined) {
    error("箱子金额不存在");
  }
  const openedCase: PublicOpenedCase = { caseNumber, value };
  const unopenedCaseNumbers = game.publicState.unopenedCaseNumbers.filter((entry) => entry !== caseNumber);
  const remainingPrizeValues = game.publicState.remainingPrizeValues.filter((entry) => entry !== value);
  const casesOpenedThisRound = game.publicState.casesOpenedThisRound + 1;
  const shouldAskOffer = casesOpenedThisRound >= game.publicState.casesToOpenThisRound || unopenedCaseNumbers.length <= 2;
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: shouldAskOffer ? "WAITING_FOR_BANKER_OFFER" : "OPENING_CASES",
      openedCases: [...game.publicState.openedCases, openedCase],
      unopenedCaseNumbers,
      remainingPrizeValues,
      casesOpenedThisRound,
      casesToOpenThisRound: shouldAskOffer ? 0 : roundTarget(config, game.publicState.roundIndex, unopenedCaseNumbers.length - 1)
    }
  };
}

export function submitOffer(game: CoreGame, playerId: string, amount: Money): CoreGame {
  assertPhase(game.publicState, "WAITING_FOR_BANKER_OFFER");
  assertRole(game.publicState.players, playerId, "banker");
  return applyBankerOffer(game, amount);
}

function expectedValue(values: Money[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function applyBankerOffer(game: CoreGame, amount: Money, bankerMessage?: string): CoreGame {
  assertPhase(game.publicState, "WAITING_FOR_BANKER_OFFER");
  if (!Number.isInteger(amount) || amount < 0) {
    error("报价必须是非负整数分");
  }
  const expected = expectedValue(game.publicState.remainingPrizeValues);
  const offerRatio = expected > 0 ? amount / expected : 0;
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: "WAITING_FOR_CONTESTANT_DECISION",
      currentOffer: amount,
      currentBankerMessage: bankerMessage ?? null,
      offerHistory: [
        ...game.publicState.offerHistory,
        {
          roundIndex: game.publicState.roundIndex,
          amount,
          remainingPrizeCount: game.publicState.remainingPrizeValues.length,
          createdAt: Date.now(),
          offerRatio,
          kind: "BANKER",
          ...(bankerMessage ? { bankerMessage } : {})
        }
      ]
    }
  };
}

export function acceptOffer(game: CoreGame, playerId: string): CoreGame {
  assertPhase(game.publicState, "WAITING_FOR_CONTESTANT_DECISION");
  assertRole(game.publicState.players, playerId, "contestant");
  if (game.publicState.currentOffer === null) {
    error("当前没有可接受的报价");
  }
  const personalCaseNumber = game.publicState.personalCaseNumber ?? error("尚未选择个人箱");
  const personalCaseValue = game.privateState.caseValues[personalCaseNumber] ?? error("个人箱金额不存在");
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: "GAME_OVER",
      finalPayout: game.publicState.currentOffer,
      endingType: "DEAL",
      personalCaseValue,
      finalCaseValues: finalCaseValues(game.privateState)
    }
  };
}

export function rejectOffer(game: CoreGame, playerId: string, config: GameConfig = defaultGameConfig): CoreGame {
  assertPhase(game.publicState, "WAITING_FOR_CONTESTANT_DECISION");
  assertRole(game.publicState.players, playerId, "contestant");
  return advanceAfterOffer(game, config, true);
}

function advanceAfterOffer(game: CoreGame, config: GameConfig, trackContestantRejection: boolean): CoreGame {
  const personalCaseNumber = game.publicState.personalCaseNumber ?? error("尚未选择个人箱");
  const currentOffer = game.publicState.currentOffer;
  const rejectedOfferRatio = currentOffer === null ? 0 : currentOffer / Math.max(1, expectedValue(game.publicState.remainingPrizeValues));
  const rejectionCount = game.publicState.rejectionCount + (trackContestantRejection ? 1 : 0);
  const highestRejectedOfferRatio = trackContestantRejection
    ? Math.max(game.publicState.highestRejectedOfferRatio, rejectedOfferRatio)
    : game.publicState.highestRejectedOfferRatio;
  const nonPersonalUnopened = game.publicState.unopenedCaseNumbers.filter((entry) => entry !== personalCaseNumber);
  if (nonPersonalUnopened.length <= 1) {
    const personalCaseValue = game.privateState.caseValues[personalCaseNumber] ?? error("个人箱金额不存在");
    const lastCaseNumber = nonPersonalUnopened[0];
    const lastCaseValue = lastCaseNumber === undefined ? undefined : game.privateState.caseValues[lastCaseNumber];
    const openedCases =
      lastCaseNumber !== undefined && lastCaseValue !== undefined
        ? [...game.publicState.openedCases, { caseNumber: lastCaseNumber, value: lastCaseValue }]
        : game.publicState.openedCases;
    return {
      privateState: game.privateState,
      publicState: {
        ...game.publicState,
        phase: "GAME_OVER",
        openedCases,
        unopenedCaseNumbers: [personalCaseNumber],
        remainingPrizeValues: [personalCaseValue],
        currentOffer: null,
        currentBankerMessage: null,
        pendingNegotiation: null,
        rejectionCount,
        highestRejectedOfferRatio,
        finalPayout: personalCaseValue,
        endingType: "CASE_VALUE",
        personalCaseValue,
        finalCaseValues: finalCaseValues(game.privateState)
      }
    };
  }
  const roundIndex = game.publicState.roundIndex + 1;
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: "OPENING_CASES",
      roundIndex,
      casesOpenedThisRound: 0,
      casesToOpenThisRound: roundTarget(config, roundIndex, nonPersonalUnopened.length),
      currentOffer: null,
      currentBankerMessage: null,
      pendingNegotiation: null,
      rejectionCount,
      highestRejectedOfferRatio
    }
  };
}

export function requestNegotiation(game: CoreGame, playerId: string, requestedAmount: Money): CoreGame {
  assertPhase(game.publicState, "WAITING_FOR_CONTESTANT_DECISION");
  assertRole(game.publicState.players, playerId, "contestant");
  const currentOffer = game.publicState.currentOffer;
  if (currentOffer === null) {
    error("当前没有可讨价还价的报价");
  }
  if (game.publicState.negotiationsUsed >= game.publicState.rules.negotiationLimit) {
    error("本局讨价还价机会已经用完");
  }
  if (!Number.isSafeInteger(requestedAmount) || requestedAmount < 0 || requestedAmount > MAX_OFFER_CENTS) {
    error("讨价还价金额无效");
  }
  if (requestedAmount <= currentOffer) {
    error("讨价还价金额必须高于当前报价");
  }
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE",
      negotiationsUsed: game.publicState.negotiationsUsed + 1,
      pendingNegotiation: {
        originalOffer: currentOffer,
        requestedAmount,
        requestedAt: Date.now()
      }
    }
  };
}

export function respondToNegotiation(
  game: CoreGame,
  playerId: string,
  accepted: boolean,
  config: GameConfig = defaultGameConfig
): CoreGame {
  assertRole(game.publicState.players, playerId, "banker");
  return applyNegotiationResponse(game, accepted, config);
}

export function applyNegotiationResponse(
  game: CoreGame,
  accepted: boolean,
  config: GameConfig = defaultGameConfig
): CoreGame {
  assertPhase(game.publicState, "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE");
  const pending = game.publicState.pendingNegotiation ?? error("当前没有待回应的讨价还价请求");
  const resolvedAt = Date.now();
  const negotiationHistory = [
    ...game.publicState.negotiationHistory,
    {
      ...pending,
      result: accepted ? ("ACCEPTED" as const) : ("REJECTED" as const),
      resolvedAt
    }
  ];
  if (!accepted) {
    return advanceAfterOffer(
      {
        privateState: game.privateState,
        publicState: {
          ...game.publicState,
          pendingNegotiation: null,
          negotiationHistory
        }
      },
      config,
      false
    );
  }

  const expected = expectedValue(game.publicState.remainingPrizeValues);
  const offerRatio = expected > 0 ? pending.requestedAmount / expected : 0;
  return {
    privateState: game.privateState,
    publicState: {
      ...game.publicState,
      phase: "WAITING_FOR_CONTESTANT_DECISION",
      currentOffer: pending.requestedAmount,
      currentBankerMessage: "银行家接受了参赛者的讨价还价。",
      pendingNegotiation: null,
      negotiationHistory,
      offerHistory: [
        ...game.publicState.offerHistory,
        {
          roundIndex: game.publicState.roundIndex,
          amount: pending.requestedAmount,
          remainingPrizeCount: game.publicState.remainingPrizeValues.length,
          createdAt: resolvedAt,
          offerRatio,
          kind: "NEGOTIATED"
        }
      ]
    }
  };
}

export { calculateBankerOffer, roundBankerOfferCents } from "./banker/calculateBankerOffer.js";
export type {
  BankerDifficulty,
  BankerMessageType,
  BankerOfferAnalysis,
  BankerOfferInput,
  BankerOfferResult,
  BankerPersonality,
  PublicBankerState
} from "./banker/bankerTypes.js";
