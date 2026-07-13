export interface PrizeStatistics {
  expectedValueCents: number;
  medianCents: number;
  standardDeviationCents: number;
  coefficientOfVariation: number;
  expectedValueWithoutMaximumCents: number;
  resilience: number;
  medianRatio: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function assertPublicPrizeValues(values: number[]): void {
  if (values.length === 0) {
    throw new Error("remainingPrizeCents must not be empty");
  }
  if (values.length === 1) {
    throw new Error("remainingPrizeCents must contain at least two values before an offer");
  }
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("remainingPrizeCents must contain non-negative safe integer cents");
    }
  }
}

export function average(values: number[]): number {
  if (values.length === 0) {
    throw new Error("Cannot average an empty array");
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values: number[]): number {
  if (values.length === 0) {
    throw new Error("Cannot calculate median for an empty array");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0;
  }
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function expectedValueWithoutMaximum(values: number[]): number {
  if (values.length <= 1) {
    throw new Error("Cannot remove maximum from fewer than two values");
  }
  const sorted = [...values].sort((a, b) => a - b);
  sorted.pop();
  return average(sorted);
}

export function standardDeviation(values: number[], expectedValue = average(values)): number {
  const variance = average(values.map((value) => (value - expectedValue) ** 2));
  return Math.sqrt(variance);
}

export function calculatePrizeStatistics(values: number[]): PrizeStatistics {
  assertPublicPrizeValues(values);
  const expectedValueCents = average(values);
  const medianCents = median(values);
  const expectedValueWithoutMaximumCents = expectedValueWithoutMaximum(values);
  const standardDeviationCents = standardDeviation(values, expectedValueCents);
  const coefficientOfVariation = expectedValueCents > 0 ? standardDeviationCents / expectedValueCents : 0;
  const resilience = expectedValueCents > 0 ? clamp(expectedValueWithoutMaximumCents / expectedValueCents, 0, 1) : 0;
  const medianRatio = expectedValueCents > 0 ? clamp(medianCents / expectedValueCents, 0, 1) : 0;

  return {
    expectedValueCents,
    medianCents,
    standardDeviationCents,
    coefficientOfVariation,
    expectedValueWithoutMaximumCents,
    resilience,
    medianRatio
  };
}
