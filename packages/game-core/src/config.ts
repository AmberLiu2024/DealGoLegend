import type { GameConfig, Money } from "@deal-go-legend/shared";

export const DEFAULT_PRIZE_VALUES: Money[] = [
  1, 100, 500, 1000, 2500, 5000, 7500, 10000, 20000, 30000, 40000, 50000,
  75000, 100000, 500000, 1000000, 2500000, 5000000, 7500000, 10000000,
  20000000, 30000000, 40000000, 50000000, 75000000, 100000000
];

export const DEFAULT_CASES_PER_ROUND = [6, 5, 4, 3, 2, 1, 1, 1];

export const defaultGameConfig: GameConfig = {
  caseCount: 26,
  prizeValues: DEFAULT_PRIZE_VALUES,
  casesPerRound: DEFAULT_CASES_PER_ROUND,
  currency: "USD",
  roomExpirationMinutes: 30,
  reconnectGracePeriodSeconds: 300,
  negotiationLimit: 1,
  autoSwapRoles: true
};

export function validateGameConfig(config: GameConfig): void {
  if (!Number.isInteger(config.caseCount) || config.caseCount < 2) {
    throw new Error("caseCount must be an integer greater than 1");
  }
  if (config.prizeValues.length !== config.caseCount) {
    throw new Error("caseCount must match prizeValues length");
  }
  if (config.casesPerRound.length === 0) {
    throw new Error("casesPerRound must not be empty");
  }
  const prizes = new Set(config.prizeValues);
  if (prizes.size !== config.prizeValues.length) {
    throw new Error("prizeValues must be unique");
  }
  for (const value of config.prizeValues) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error("prizeValues must be non-negative integer cents");
    }
  }
  for (const count of config.casesPerRound) {
    if (!Number.isInteger(count) || count <= 0) {
      throw new Error("casesPerRound values must be positive integers");
    }
  }
  if (!Number.isInteger(config.negotiationLimit) || config.negotiationLimit < 0 || config.negotiationLimit > 5) {
    throw new Error("negotiationLimit must be an integer from 0 to 5");
  }
  const firstScheduledOpenCount = config.casesPerRound.reduce((sum, count) => sum + count, 0);
  if (firstScheduledOpenCount > config.caseCount - 2) {
    throw new Error("casesPerRound opens too many cases before final offer");
  }
}
