import type { BankerDifficulty, BankerPersonality } from "@deal-go-legend/shared";

export type { BankerDifficulty, BankerPersonality };

export type BankerMessageType =
  | "EARLY_LOW_OFFER"
  | "BOARD_IMPROVED"
  | "BOARD_COLLAPSED"
  | "SINGLE_TOP_PRIZE"
  | "STABLE_HIGH_BOARD"
  | "FINAL_ROUND"
  | "GENERIC";

export interface PublicBankerState {
  remainingPrizeCents: number[];
  offerIndex: number;
  previousOfferCents: number | null;
  offerHistoryCents: number[];
  rejectionCount: number;
  highestRejectedOfferRatio: number;
}

export interface BankerOfferInput {
  state: PublicBankerState;
  difficulty: BankerDifficulty;
  personality: BankerPersonality;
  rng?: () => number;
}

export interface BankerOfferAnalysis {
  expectedValueCents: number;
  medianCents: number;
  standardDeviationCents: number;
  coefficientOfVariation: number;
  expectedValueWithoutMaximumCents: number;
  resilience: number;
  medianRatio: number;
  baseOfferRatio: number;
  boardFactor: number;
  difficultyFactor: number;
  behaviorFactor: number;
  randomFactor: number;
  finalOfferRatio: number;
}

export interface BankerOfferResult {
  offerCents: number;
  message: string;
  messageType: BankerMessageType;
  analysis: BankerOfferAnalysis;
}
