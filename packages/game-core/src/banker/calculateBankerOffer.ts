import { BANKER_CONFIG, DIFFICULTY_FACTORS, validateBankerConfig } from "./bankerConfig.js";
import type { BankerMessageType, BankerOfferInput, BankerOfferResult, BankerPersonality } from "./bankerTypes.js";
import { calculatePrizeStatistics, clamp } from "./statistics.js";

function randomBetween(rng: () => number, min: number, max: number): number {
  return min + clamp(rng(), 0, 1) * (max - min);
}

function baseOfferRatio(offerIndex: number, remainingPrizeCount: number): number {
  if (remainingPrizeCount === 2) {
    return 0;
  }
  const index = Math.max(0, Math.floor(offerIndex));
  return BANKER_CONFIG.baseOfferRatios[index] ?? BANKER_CONFIG.baseOfferRatios[BANKER_CONFIG.baseOfferRatios.length - 1] ?? 0.96;
}

function finalRoundRatio(values: number[]): number {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spreadRatio = high > 0 ? (high - low) / high : 0;
  return clamp(0.98 - 0.18 * spreadRatio, 0.78, 0.98);
}

function maximumOfferRatio(remainingPrizeCount: number, offerIndex: number): number {
  if (remainingPrizeCount === 2) {
    return BANKER_CONFIG.finalMaximumOfferRatio;
  }
  if (offerIndex >= BANKER_CONFIG.baseOfferRatios.length - 1) {
    return BANKER_CONFIG.lateMaximumOfferRatio;
  }
  return BANKER_CONFIG.normalMaximumOfferRatio;
}

function randomFactor(personality: BankerPersonality, rng: () => number): number {
  if (personality === "rational") {
    return randomBetween(rng, 0.98, 1.02);
  }
  return randomBetween(rng, 0.97, 1.03);
}

function behaviorFactor(input: BankerOfferInput, baseRatio: number): number {
  if (input.personality !== "adaptive") {
    return 1;
  }
  const rejectionBonus = Math.min(input.state.rejectionCount, 4) * 0.01;
  const thresholdBonus = clamp(input.state.highestRejectedOfferRatio - baseRatio, 0, BANKER_CONFIG.maximumBehaviorBonus);
  return 1 + Math.min(Math.max(rejectionBonus, thresholdBonus), BANKER_CONFIG.maximumBehaviorBonus);
}

function messageType(values: number[], finalOfferRatio: number, offerIndex: number): BankerMessageType {
  if (values.length === 2) return "FINAL_ROUND";
  const sorted = [...values].sort((a, b) => a - b);
  const high = sorted[sorted.length - 1] ?? 0;
  const secondHigh = sorted[sorted.length - 2] ?? 0;
  const expected = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  if (offerIndex <= 1 && finalOfferRatio < 0.35) return "EARLY_LOW_OFFER";
  if (high > 0 && secondHigh / high < 0.25) return "SINGLE_TOP_PRIZE";
  if (expected > 0 && secondHigh / expected > 1.2) return "STABLE_HIGH_BOARD";
  if (finalOfferRatio > 0.78) return "BOARD_IMPROVED";
  if (finalOfferRatio < 0.42) return "BOARD_COLLAPSED";
  return "GENERIC";
}

function messageFor(type: BankerMessageType): string {
  const messages: Record<BankerMessageType, string> = {
    EARLY_LOW_OFFER: "银行家认为现在还早，先给出一个试探性的报价。",
    BOARD_IMPROVED: "你淘汰了多个低金额，银行家不得不提高报价。",
    BOARD_COLLAPSED: "高金额减少后，银行家重新掌握了主动权。",
    SINGLE_TOP_PRIZE: "你的局面仍然依赖最后一个大奖。",
    STABLE_HIGH_BOARD: "剩余奖金较为稳定，这是一个接近期望值的报价。",
    FINAL_ROUND: "这是最后一次报价，你必须在确定金额和最终箱子之间选择。",
    GENERIC: "银行家根据当前公开局面给出了这次报价。"
  };
  return messages[type];
}

export function roundBankerOfferCents(amountCents: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return 0;
  }
  const amount = amountCents / 100;
  let unit = 1;
  if (amount < 100) unit = 1;
  else if (amount < 1_000) unit = 10;
  else if (amount < 10_000) unit = 100;
  else if (amount < 100_000) unit = 1_000;
  else if (amount < 500_000) unit = 5_000;
  else unit = 10_000;
  return Math.round(amount / unit) * unit * 100;
}

export function calculateBankerOffer(input: BankerOfferInput): BankerOfferResult {
  validateBankerConfig();
  const rng = input.rng ?? Math.random;
  const values = [...input.state.remainingPrizeCents];
  const statistics = calculatePrizeStatistics(values);
  const maxRemaining = Math.max(...values);
  const rawBaseOfferRatio = values.length === 2 ? finalRoundRatio(values) : baseOfferRatio(input.state.offerIndex, values.length);
  const boardFactor =
    values.length === 2
      ? 1
      : clamp(
          0.78 +
            0.12 * statistics.resilience +
            0.1 * statistics.medianRatio -
            0.06 * Math.min(statistics.coefficientOfVariation, 2),
          0.7,
          1.03
        );
  const difficultyFactor = DIFFICULTY_FACTORS[input.difficulty];
  const behavior = behaviorFactor(input, rawBaseOfferRatio);
  const random = randomFactor(input.personality, rng);
  const calculatedRatio = rawBaseOfferRatio * boardFactor * difficultyFactor * behavior * random;
  const finalOfferRatio = clamp(
    calculatedRatio,
    BANKER_CONFIG.minimumOfferRatio,
    maximumOfferRatio(values.length, input.state.offerIndex)
  );

  const unroundedOffer = statistics.expectedValueCents * finalOfferRatio;
  const roundedOffer =
    input.personality === "showman" ? roundBankerOfferCents(unroundedOffer) : Math.round(unroundedOffer);
  const cappedOffer = Math.min(roundedOffer, maxRemaining, Math.floor(statistics.expectedValueCents));
  const offerCents = Math.max(0, Number.isSafeInteger(cappedOffer) ? cappedOffer : 0);
  const type = messageType(values, finalOfferRatio, input.state.offerIndex);

  return {
    offerCents,
    messageType: type,
    message: messageFor(type),
    analysis: {
      ...statistics,
      baseOfferRatio: rawBaseOfferRatio,
      boardFactor,
      difficultyFactor,
      behaviorFactor: behavior,
      randomFactor: random,
      finalOfferRatio
    }
  };
}
