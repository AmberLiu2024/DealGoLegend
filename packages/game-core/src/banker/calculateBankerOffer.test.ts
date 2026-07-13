import { describe, expect, it } from "vitest";
import {
  calculateBankerOffer,
  roundBankerOfferCents
} from "./calculateBankerOffer.js";
import type { BankerOfferInput, PublicBankerState } from "./bankerTypes.js";
import {
  average,
  calculatePrizeStatistics,
  expectedValueWithoutMaximum,
  median,
  standardDeviation
} from "./statistics.js";

function state(values: number[], offerIndex = 0, overrides: Partial<PublicBankerState> = {}): PublicBankerState {
  return {
    remainingPrizeCents: values,
    offerIndex,
    previousOfferCents: null,
    offerHistoryCents: [],
    rejectionCount: 0,
    highestRejectedOfferRatio: 0,
    ...overrides
  };
}

function input(values: number[], offerIndex = 0, overrides: Partial<BankerOfferInput> = {}): BankerOfferInput {
  return {
    state: state(values, offerIndex),
    difficulty: "normal",
    personality: "rational",
    rng: () => 0.5,
    ...overrides
  };
}

describe("banker statistics", () => {
  it("calculates averages and medians", () => {
    expect(average([100, 200, 300])).toBe(200);
    expect(median([300, 100, 200])).toBe(200);
    expect(median([100, 200, 300, 400])).toBe(250);
  });

  it("calculates expected value without maximum and standard deviation", () => {
    expect(expectedValueWithoutMaximum([100, 200, 700])).toBe(150);
    expect(standardDeviation([100, 200, 300], 200)).toBeCloseTo(81.649658, 5);
  });

  it("does not produce NaN or Infinity when expected value is zero", () => {
    const stats = calculatePrizeStatistics([0, 0]);
    expect(Number.isFinite(stats.coefficientOfVariation)).toBe(true);
    expect(Number.isFinite(stats.resilience)).toBe(true);
    expect(Number.isFinite(stats.medianRatio)).toBe(true);
  });
});

describe("banker offer rules", () => {
  const stableBoard = [100_000, 300_000, 500_000, 1_000_000, 2_000_000, 3_000_000];
  const singleTopBoard = [100, 500, 1_000, 2_000, 3_000, 3_000_000];

  it("generates non-negative safe integer offers within caps", () => {
    const result = calculateBankerOffer(input(stableBoard));
    const expectedValue = average(stableBoard);
    expect(Number.isSafeInteger(result.offerCents)).toBe(true);
    expect(result.offerCents).toBeGreaterThanOrEqual(0);
    expect(result.offerCents).toBeLessThanOrEqual(Math.max(...stableBoard));
    expect(result.offerCents).toBeLessThanOrEqual(Math.floor(expectedValue));
  });

  it("uses lower early base ratios than later ratios", () => {
    const early = calculateBankerOffer(input(stableBoard, 0)).analysis.baseOfferRatio;
    const late = calculateBankerOffer(input(stableBoard, 8)).analysis.baseOfferRatio;
    expect(early).toBeLessThan(late);
  });

  it("orders difficulty generosity as easy, normal, hard, ruthless", () => {
    const easy = calculateBankerOffer(input(stableBoard, 3, { difficulty: "easy" })).offerCents;
    const normal = calculateBankerOffer(input(stableBoard, 3, { difficulty: "normal" })).offerCents;
    const hard = calculateBankerOffer(input(stableBoard, 3, { difficulty: "hard" })).offerCents;
    const ruthless = calculateBankerOffer(input(stableBoard, 3, { difficulty: "ruthless" })).offerCents;
    expect(easy).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(hard);
    expect(hard).toBeGreaterThan(ruthless);
  });

  it("pays a higher ratio for stable high boards than single-top boards", () => {
    const stable = calculateBankerOffer(input(stableBoard, 2)).analysis.finalOfferRatio;
    const singleTop = calculateBankerOffer(input(singleTopBoard, 2)).analysis.finalOfferRatio;
    expect(stable).toBeGreaterThan(singleTop);
  });

  it("is deterministic with a fixed rng", () => {
    const a = calculateBankerOffer(input(stableBoard, 4, { rng: () => 0.25 }));
    const b = calculateBankerOffer(input(stableBoard, 4, { rng: () => 0.25 }));
    expect(a).toEqual(b);
  });

  it("keeps random variation inside the personality ranges", () => {
    const low = calculateBankerOffer(input(stableBoard, 4, { rng: () => 0, personality: "rational" })).analysis.randomFactor;
    const high = calculateBankerOffer(input(stableBoard, 4, { rng: () => 1, personality: "rational" })).analysis.randomFactor;
    const showmanLow = calculateBankerOffer(input(stableBoard, 4, { rng: () => 0, personality: "showman" })).analysis.randomFactor;
    const showmanHigh = calculateBankerOffer(input(stableBoard, 4, { rng: () => 1, personality: "showman" })).analysis.randomFactor;
    expect(low).toBeCloseTo(0.98);
    expect(high).toBeCloseTo(1.02);
    expect(showmanLow).toBeCloseTo(0.97);
    expect(showmanHigh).toBeCloseTo(1.03);
  });

  it("rounds banker offers theatrically", () => {
    expect(roundBankerOfferCents(12_34)).toBe(1_200);
    expect(roundBankerOfferCents(155_00)).toBe(160_00);
    expect(roundBankerOfferCents(1_550_00)).toBe(1_600_00);
    expect(roundBankerOfferCents(15_500_00)).toBe(16_000_00);
    expect(roundBankerOfferCents(155_500_00)).toBe(155_000_00);
    expect(roundBankerOfferCents(555_500_00)).toBe(560_000_00);
  });

  it("caps upward rounding at expected value", () => {
    const result = calculateBankerOffer(
      input([100_00, 110_00, 120_00], 8, {
        difficulty: "easy",
        personality: "showman",
        rng: () => 1
      })
    );
    expect(result.offerCents).toBeLessThanOrEqual(Math.floor(average([100_00, 110_00, 120_00])));
  });

  it("does not crash when offerIndex is out of range", () => {
    expect(calculateBankerOffer(input(stableBoard, 999)).offerCents).toBeGreaterThanOrEqual(0);
  });

  it("rejects invalid prize arrays", () => {
    expect(() => calculateBankerOffer(input([]))).toThrow("must not be empty");
    expect(() => calculateBankerOffer(input([100]))).toThrow("at least two");
    expect(() => calculateBankerOffer(input([100, -1]))).toThrow("non-negative");
    expect(() => calculateBankerOffer(input([100, Number.MAX_SAFE_INTEGER + 1]))).toThrow("safe integer");
  });
});

describe("final two-case banker rules", () => {
  it("offers close to 98 percent when the two amounts are close", () => {
    const result = calculateBankerOffer(input([100_000_00, 110_000_00], 8));
    expect(result.analysis.baseOfferRatio).toBeGreaterThan(0.96);
    expect(result.analysis.finalOfferRatio).toBeLessThanOrEqual(0.99);
  });

  it("lowers the offer ratio when the two amounts are far apart", () => {
    const result = calculateBankerOffer(input([0, 1_000_000_00], 8));
    expect(result.analysis.baseOfferRatio).toBeGreaterThanOrEqual(0.78);
    expect(result.analysis.baseOfferRatio).toBeLessThan(0.83);
    expect(result.offerCents).toBeLessThanOrEqual(Math.floor(average([0, 1_000_000_00])));
  });

  it("handles two zero values", () => {
    const result = calculateBankerOffer(input([0, 0], 8));
    expect(result.offerCents).toBe(0);
    expect(Number.isFinite(result.analysis.finalOfferRatio)).toBe(true);
  });
});

describe("adaptive banker", () => {
  it("raises behavior factor modestly after rejections", () => {
    const base = calculateBankerOffer(input([100_000, 200_000, 300_000], 2, { personality: "adaptive" }));
    const adapted = calculateBankerOffer(
      input([100_000, 200_000, 300_000], 2, {
        personality: "adaptive",
        state: state([100_000, 200_000, 300_000], 2, { rejectionCount: 3 })
      })
    );
    expect(adapted.analysis.behaviorFactor).toBeGreaterThan(base.analysis.behaviorFactor);
    expect(adapted.analysis.behaviorFactor).toBeLessThanOrEqual(1.05);
  });

  it("caps behavior bonus and cannot grow forever", () => {
    const result = calculateBankerOffer(
      input([100_000, 200_000, 300_000], 2, {
        personality: "adaptive",
        state: state([100_000, 200_000, 300_000], 2, {
          rejectionCount: 100,
          highestRejectedOfferRatio: 9
        })
      })
    );
    expect(result.analysis.behaviorFactor).toBe(1.05);
  });

  it("rational ignores behavior while adaptive uses rejection history", () => {
    const publicState = state([100_000, 200_000, 300_000], 2, {
      rejectionCount: 4,
      highestRejectedOfferRatio: 0.9
    });
    const rational = calculateBankerOffer(input(publicState.remainingPrizeCents, 2, { personality: "rational", state: publicState }));
    const adaptive = calculateBankerOffer(input(publicState.remainingPrizeCents, 2, { personality: "adaptive", state: publicState }));
    expect(rational.analysis.behaviorFactor).toBe(1);
    expect(adaptive.analysis.behaviorFactor).toBe(1.05);
  });
});

describe("banker fairness boundary", () => {
  it("public input does not contain hidden prize fields", () => {
    const forbiddenKeys = ["casePrizeMapping", "personalCaseValue", "hiddenCases", "nextCaseValue"];
    const publicState = state([100, 200], 0);
    for (const key of forbiddenKeys) {
      expect(key in publicState).toBe(false);
    }
  });
});
