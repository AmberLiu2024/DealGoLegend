import type { BankerDifficulty } from "./bankerTypes.js";

export const BANKER_CONFIG = {
  baseOfferRatios: [0.22, 0.32, 0.43, 0.55, 0.66, 0.74, 0.82, 0.9, 0.96],
  minimumOfferRatio: 0.1,
  normalMaximumOfferRatio: 0.96,
  lateMaximumOfferRatio: 1,
  finalMaximumOfferRatio: 0.99,
  maximumBehaviorBonus: 0.05,
  maximumRejectionBonus: 0.04,
  specialOfferEnabled: false
} as const;

export const DIFFICULTY_FACTORS: Record<BankerDifficulty, number> = {
  easy: 1.12,
  normal: 1,
  hard: 0.9,
  ruthless: 0.82
} as const;

export function validateBankerConfig(): void {
  const values = [
    ...BANKER_CONFIG.baseOfferRatios,
    BANKER_CONFIG.minimumOfferRatio,
    BANKER_CONFIG.normalMaximumOfferRatio,
    BANKER_CONFIG.lateMaximumOfferRatio,
    BANKER_CONFIG.finalMaximumOfferRatio,
    BANKER_CONFIG.maximumBehaviorBonus,
    BANKER_CONFIG.maximumRejectionBonus,
    ...Object.values(DIFFICULTY_FACTORS)
  ];
  for (const value of values) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error("Banker config ratios must be finite non-negative numbers");
    }
  }
  for (let index = 1; index < BANKER_CONFIG.baseOfferRatios.length; index += 1) {
    const previous = BANKER_CONFIG.baseOfferRatios[index - 1];
    const current = BANKER_CONFIG.baseOfferRatios[index];
    if (previous === undefined || current === undefined || current < previous) {
      throw new Error("Banker base offer ratios must be increasing");
    }
  }
  if (
    BANKER_CONFIG.normalMaximumOfferRatio < BANKER_CONFIG.minimumOfferRatio ||
    BANKER_CONFIG.lateMaximumOfferRatio < BANKER_CONFIG.minimumOfferRatio ||
    BANKER_CONFIG.finalMaximumOfferRatio < BANKER_CONFIG.minimumOfferRatio
  ) {
    throw new Error("Banker maximum ratios must be greater than minimum ratio");
  }
  for (const value of Object.values(DIFFICULTY_FACTORS)) {
    if (value <= 0) {
      throw new Error("Banker difficulty factors must be positive");
    }
  }
}
