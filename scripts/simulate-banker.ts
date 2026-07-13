import { calculateBankerOffer } from "../packages/game-core/src/banker/calculateBankerOffer.js";
import type { BankerDifficulty, BankerPersonality } from "../packages/game-core/src/banker/bankerTypes.js";
import { DEFAULT_PRIZE_VALUES } from "../packages/game-core/src/config.js";

const difficulties: BankerDifficulty[] = ["easy", "normal", "hard", "ruthless"];
const personalities: BankerPersonality[] = ["rational", "showman", "adaptive"];
const iterations = 100_000;

interface Bucket {
  count: number;
  ratioSum: number;
}

function add(bucket: Bucket, ratio: number): void {
  bucket.count += 1;
  bucket.ratioSum += ratio;
}

function average(bucket: Bucket): number {
  return bucket.count === 0 ? 0 : bucket.ratioSum / bucket.count;
}

function sampleBoard(): { values: number[]; offerIndex: number } {
  const offerIndex = Math.floor(Math.random() * 9);
  const remainingCount = Math.max(2, 26 - [6, 11, 15, 18, 20, 21, 22, 23, 24][offerIndex]!);
  const shuffled = [...DEFAULT_PRIZE_VALUES].sort(() => Math.random() - 0.5);
  return {
    values: shuffled.slice(0, remainingCount),
    offerIndex
  };
}

const byRound = new Map<number, Bucket>();
const byDifficulty = new Map<BankerDifficulty, Bucket>();
const byPersonality = new Map<BankerPersonality, Bucket>();
const singleTop: Bucket = { count: 0, ratioSum: 0 };
const stable: Bucket = { count: 0, ratioSum: 0 };

let minRatio = Number.POSITIVE_INFINITY;
let maxRatio = 0;
let negativeOffers = 0;
let aboveExpected = 0;
let invalidNumbers = 0;

for (let index = 0; index < iterations; index += 1) {
  const { values, offerIndex } = sampleBoard();
  const difficulty = difficulties[index % difficulties.length]!;
  const personality = personalities[index % personalities.length]!;
  const expected = values.reduce((sum, value) => sum + value, 0) / values.length;
  const result = calculateBankerOffer({
    state: {
      remainingPrizeCents: values,
      offerIndex,
      previousOfferCents: null,
      offerHistoryCents: [],
      rejectionCount: index % 6,
      highestRejectedOfferRatio: 0.4 + (index % 4) * 0.04
    },
    difficulty,
    personality,
    rng: Math.random
  });
  const ratio = expected > 0 ? result.offerCents / expected : 0;
  add(byRound.get(offerIndex) ?? byRound.set(offerIndex, { count: 0, ratioSum: 0 }).get(offerIndex)!, ratio);
  add(byDifficulty.get(difficulty) ?? byDifficulty.set(difficulty, { count: 0, ratioSum: 0 }).get(difficulty)!, ratio);
  add(byPersonality.get(personality) ?? byPersonality.set(personality, { count: 0, ratioSum: 0 }).get(personality)!, ratio);

  const sorted = [...values].sort((a, b) => a - b);
  const high = sorted[sorted.length - 1] ?? 0;
  const secondHigh = sorted[sorted.length - 2] ?? 0;
  if (high > 0 && secondHigh / high < 0.25) add(singleTop, ratio);
  if (expected > 0 && secondHigh / expected > 1.2) add(stable, ratio);

  minRatio = Math.min(minRatio, ratio);
  maxRatio = Math.max(maxRatio, ratio);
  if (result.offerCents < 0) negativeOffers += 1;
  if (result.offerCents > Math.floor(expected)) aboveExpected += 1;
  if (!Number.isFinite(ratio) || !Number.isSafeInteger(result.offerCents)) invalidNumbers += 1;
}

console.log("Banker simulation summary");
console.log(`Iterations: ${iterations}`);
console.log(`Min ratio: ${minRatio.toFixed(4)}`);
console.log(`Max ratio: ${maxRatio.toFixed(4)}`);
console.log(`Negative offers: ${negativeOffers}`);
console.log(`Offers above expected value: ${aboveExpected}`);
console.log(`NaN/Infinity/unsafe offers: ${invalidNumbers}`);
console.log("\nAverage ratio by round:");
for (const [round, bucket] of [...byRound.entries()].sort((a, b) => a[0] - b[0])) {
  console.log(`  ${round}: ${average(bucket).toFixed(4)}`);
}
console.log("\nAverage ratio by difficulty:");
for (const difficulty of difficulties) {
  console.log(`  ${difficulty}: ${average(byDifficulty.get(difficulty) ?? { count: 0, ratioSum: 0 }).toFixed(4)}`);
}
console.log("\nAverage ratio by personality:");
for (const personality of personalities) {
  console.log(`  ${personality}: ${average(byPersonality.get(personality) ?? { count: 0, ratioSum: 0 }).toFixed(4)}`);
}
console.log("\nBoard shape:");
console.log(`  single top prize: ${average(singleTop).toFixed(4)}`);
console.log(`  stable high board: ${average(stable).toFixed(4)}`);
