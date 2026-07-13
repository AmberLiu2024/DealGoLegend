export type Money = number;

export type Role = "contestant" | "banker";
export type Seat = Role | "spectator";

export type GameMode = "SINGLE_PLAYER" | "TWO_PLAYER";

export type BankerDifficulty = "easy" | "normal" | "hard" | "ruthless";

export type BankerPersonality = "rational" | "showman" | "adaptive";

export interface SinglePlayerConfig {
  bankerDifficulty: BankerDifficulty;
  bankerPersonality: BankerPersonality;
}

export type GamePhase =
  | "LOBBY"
  | "ROLE_SELECTION"
  | "READY"
  | "CHOOSING_PERSONAL_CASE"
  | "OPENING_CASES"
  | "WAITING_FOR_BANKER_OFFER"
  | "WAITING_FOR_CONTESTANT_DECISION"
  | "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE"
  | "FINAL_REVEAL"
  | "GAME_OVER";

export interface GameError {
  code: string;
  message: string;
}

export type SocketResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: GameError };

export interface PublicPlayerState {
  id: string;
  nickname: string;
  role: Role | null;
  ready: boolean;
  connected: boolean;
  isYou?: boolean;
}

export interface PublicOpenedCase {
  caseNumber: number;
  value: Money;
}

export interface OfferRecord {
  roundIndex: number;
  amount: Money;
  remainingPrizeCount: number;
  createdAt: number;
  offerRatio: number;
  kind?: "BANKER" | "NEGOTIATED";
  bankerMessage?: string;
}

export interface RoomRules {
  prizeValues: Money[];
  casesPerRound: number[];
  negotiationLimit: number;
  autoSwapRoles: boolean;
}

export interface PendingNegotiation {
  originalOffer: Money;
  requestedAmount: Money;
  requestedAt: number;
}

export interface NegotiationRecord extends PendingNegotiation {
  result: "ACCEPTED" | "REJECTED";
  resolvedAt: number;
}

export interface PublicCaseValue {
  caseNumber: number;
  value: Money;
}

export interface RoundPlayerScore {
  playerId: string;
  nickname: string;
  role: Role;
  score: Money;
  totalScoreAfterRound: Money;
}

export interface RoundRecord {
  roundNumber: number;
  endedAt: number;
  endingType: "DEAL" | "CASE_VALUE";
  contestantPlayerId: string;
  bankerPlayerId: string;
  contestantNickname: string;
  bankerNickname: string;
  bankerOffer: Money;
  personalCaseValue: Money;
  contestantScore: Money;
  bankerScore: Money;
  roundScoreDiff: Money;
  totalScoreDiffAfterRound: Money;
  playerScores: RoundPlayerScore[];
}

export interface SeriesState {
  targetScoreDiff: Money | null;
  totalScoreDiff: Money;
  totalScores: RoundPlayerScore[];
  roundRecords: RoundRecord[];
  seriesOver: boolean;
  winnerPlayerId: string | null;
  winnerNickname: string | null;
}

export interface GameState {
  roomCode: string;
  version: number;
  mode: GameMode;
  singlePlayerConfig: SinglePlayerConfig | null;
  rules: RoomRules;
  phase: GamePhase;
  roundIndex: number;
  casesToOpenThisRound: number;
  casesOpenedThisRound: number;
  personalCaseNumber: number | null;
  openedCases: PublicOpenedCase[];
  unopenedCaseNumbers: number[];
  remainingPrizeValues: Money[];
  currentOffer: Money | null;
  currentBankerMessage: string | null;
  offerHistory: OfferRecord[];
  negotiationsUsed: number;
  pendingNegotiation: PendingNegotiation | null;
  negotiationHistory: NegotiationRecord[];
  rejectionCount: number;
  highestRejectedOfferRatio: number;
  finalPayout: Money | null;
  endingType: "DEAL" | "CASE_VALUE" | null;
  players: PublicPlayerState[];
  finalCaseValues?: PublicCaseValue[];
  personalCaseValue?: Money;
  series: SeriesState;
}

export interface GameConfig {
  caseCount: number;
  prizeValues: Money[];
  casesPerRound: number[];
  currency: "USD" | "CNY";
  roomExpirationMinutes: number;
  reconnectGracePeriodSeconds: number;
  negotiationLimit: number;
  autoSwapRoles: boolean;
}

export const CLIENT_EVENTS = {
  ROOM_CREATE: "room:create",
  ROOM_JOIN: "room:join",
  ROOM_LEAVE: "room:leave",
  ROOM_RECONNECT: "room:reconnect",
  ROLE_SELECT: "role:select",
  ROLE_RANDOMIZE: "role:randomize",
  PLAYER_READY: "player:ready",
  GAME_START: "game:start",
  CHOOSE_PERSONAL_CASE: "game:choose-personal-case",
  OPEN_CASE: "game:open-case",
  SUBMIT_OFFER: "game:submit-offer",
  ACCEPT_OFFER: "game:accept-offer",
  REJECT_OFFER: "game:reject-offer",
  REQUEST_NEGOTIATION: "game:request-negotiation",
  RESPOND_NEGOTIATION: "game:respond-negotiation",
  REQUEST_REMATCH: "game:request-rematch"
} as const;

export const SERVER_EVENTS = {
  ROOM_STATE: "room:state",
  GAME_STATE: "game:state",
  CASE_OPENED: "game:case-opened",
  OFFER_SUBMITTED: "game:offer-submitted",
  GAME_ENDED: "game:ended",
  PLAYER_DISCONNECTED: "player:disconnected",
  PLAYER_RECONNECTED: "player:reconnected",
  SERVER_ERROR: "server:error"
} as const;

export const MAX_OFFER_CENTS = 1_000_000_000_00;
