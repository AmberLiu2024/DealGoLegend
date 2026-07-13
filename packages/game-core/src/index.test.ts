import { describe, expect, it } from "vitest";
import type { PublicPlayerState } from "@deal-go-legend/shared";
import {
  acceptOffer,
  choosePersonalCase,
  createGame,
  DEFAULT_PRIZE_VALUES,
  defaultGameConfig,
  openCase,
  rejectOffer,
  requestNegotiation,
  respondToNegotiation,
  secureShuffle,
  submitOffer
} from "./index.js";

const players: PublicPlayerState[] = [
  { id: "p1", nickname: "A", role: "contestant", ready: true, connected: true },
  { id: "p2", nickname: "B", role: "banker", ready: true, connected: true }
];

function startedGame() {
  return choosePersonalCase(createGame("ABC234", players, defaultGameConfig, DEFAULT_PRIZE_VALUES), "p1", 1);
}

function firstOfferGame(amount = 20_000) {
  let game = startedGame();
  for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
    game = openCase(game, "p1", caseNumber);
  }
  return submitOffer(game, "p2", amount);
}

describe("game-core", () => {
  it("keeps prize and case counts aligned", () => {
    expect(defaultGameConfig.prizeValues).toHaveLength(defaultGameConfig.caseCount);
  });

  it("secure shuffle keeps every prize once", () => {
    const shuffled = secureShuffle(DEFAULT_PRIZE_VALUES);
    expect(shuffled).toHaveLength(DEFAULT_PRIZE_VALUES.length);
    expect([...shuffled].sort((a, b) => a - b)).toEqual([...DEFAULT_PRIZE_VALUES].sort((a, b) => a - b));
  });

  it("does not allow opening the personal case or opening twice", () => {
    const game = startedGame();
    expect(() => openCase(game, "p1", 1)).toThrow("不能打开自己的箱子");
    const afterOpen = openCase(game, "p1", 2);
    expect(() => openCase(afterOpen, "p1", 2)).toThrow("已经打开");
  });

  it("uses the configured round open count and enters offer phase", () => {
    let game = startedGame();
    for (const caseNumber of [2, 3, 4, 5, 6]) {
      game = openCase(game, "p1", caseNumber);
      expect(game.publicState.phase).toBe("OPENING_CASES");
    }
    game = openCase(game, "p1", 7);
    expect(game.publicState.casesOpenedThisRound).toBe(6);
    expect(game.publicState.phase).toBe("WAITING_FOR_BANKER_OFFER");
  });

  it("only banker can offer and offer moves to contestant decision", () => {
    let game = startedGame();
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      game = openCase(game, "p1", caseNumber);
    }
    expect(() => submitOffer(game, "p1", 10_000)).toThrow("只有银行家");
    game = submitOffer(game, "p2", 10_000);
    expect(game.publicState.phase).toBe("WAITING_FOR_CONTESTANT_DECISION");
    expect(game.publicState.currentOffer).toBe(10_000);
  });

  it("accepting an offer ends with the offer payout and reveals all cases", () => {
    let game = startedGame();
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      game = openCase(game, "p1", caseNumber);
    }
    game = submitOffer(game, "p2", 20_000);
    game = acceptOffer(game, "p1");
    expect(game.publicState.phase).toBe("GAME_OVER");
    expect(game.publicState.finalPayout).toBe(20_000);
    expect(game.publicState.endingType).toBe("DEAL");
    expect(game.publicState.finalCaseValues).toHaveLength(26);
  });

  it("rejecting an offer starts the next round", () => {
    let game = startedGame();
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      game = openCase(game, "p1", caseNumber);
    }
    game = submitOffer(game, "p2", 20_000);
    game = rejectOffer(game, "p1");
    expect(game.publicState.phase).toBe("OPENING_CASES");
    expect(game.publicState.roundIndex).toBe(1);
    expect(game.publicState.casesToOpenThisRound).toBe(5);
  });

  it("lets the contestant request a higher amount once and lets the banker accept it", () => {
    let game = requestNegotiation(firstOfferGame(), "p1", 25_000);
    expect(game.publicState.phase).toBe("WAITING_FOR_BANKER_NEGOTIATION_RESPONSE");
    expect(game.publicState.negotiationUsed).toBe(true);
    expect(game.publicState.pendingNegotiation?.requestedAmount).toBe(25_000);

    game = respondToNegotiation(game, "p2", true);
    expect(game.publicState.phase).toBe("WAITING_FOR_CONTESTANT_DECISION");
    expect(game.publicState.currentOffer).toBe(25_000);
    expect(game.publicState.offerHistory.at(-1)?.kind).toBe("NEGOTIATED");
    expect(game.publicState.negotiationHistory.at(-1)?.result).toBe("ACCEPTED");
    expect(() => requestNegotiation(game, "p1", 30_000)).toThrow("机会已经使用");
  });

  it("requires a higher amount and only the banker can respond", () => {
    const offered = firstOfferGame();
    expect(() => requestNegotiation(offered, "p1", 20_000)).toThrow("必须高于当前报价");
    const requested = requestNegotiation(offered, "p1", 25_000);
    expect(() => respondToNegotiation(requested, "p1", true)).toThrow("只有银行家");
  });

  it("skips the offer when the banker rejects without counting a contestant rejection", () => {
    const requested = requestNegotiation(firstOfferGame(), "p1", 25_000);
    const game = respondToNegotiation(requested, "p2", false);
    expect(game.publicState.phase).toBe("OPENING_CASES");
    expect(game.publicState.roundIndex).toBe(1);
    expect(game.publicState.currentOffer).toBeNull();
    expect(game.publicState.rejectionCount).toBe(0);
    expect(game.publicState.negotiationHistory.at(-1)?.result).toBe("REJECTED");
  });

  it("settles the personal case when the banker rejects a final negotiation", () => {
    let game = startedGame();
    let nextCase = 2;
    while (game.publicState.unopenedCaseNumbers.length > 2) {
      while (game.publicState.phase === "OPENING_CASES") {
        game = openCase(game, "p1", nextCase);
        nextCase += 1;
      }
      game = submitOffer(game, "p2", 100_000);
      if (game.publicState.unopenedCaseNumbers.length <= 2) break;
      game = rejectOffer(game, "p1");
    }
    const rejectionCount = game.publicState.rejectionCount;
    game = requestNegotiation(game, "p1", 200_000);
    game = respondToNegotiation(game, "p2", false);
    expect(game.publicState.phase).toBe("GAME_OVER");
    expect(game.publicState.endingType).toBe("CASE_VALUE");
    expect(game.publicState.rejectionCount).toBe(rejectionCount);
  });

  it("runs the final two-case flow and pays the personal case on final no deal", () => {
    let game = startedGame();
    let nextCase = 2;
    while (game.publicState.unopenedCaseNumbers.length > 2) {
      while (game.publicState.phase === "OPENING_CASES") {
        game = openCase(game, "p1", nextCase);
        nextCase += 1;
      }
      game = submitOffer(game, "p2", 100_000);
      if (game.publicState.unopenedCaseNumbers.length <= 2) {
        break;
      }
      game = rejectOffer(game, "p1");
    }
    game = rejectOffer(game, "p1");
    expect(game.publicState.phase).toBe("GAME_OVER");
    expect(game.publicState.endingType).toBe("CASE_VALUE");
    expect(game.publicState.finalPayout).toBe(1);
    expect(game.publicState.unopenedCaseNumbers).toEqual([1]);
  });

  it("blocks game actions after game over", () => {
    let game = startedGame();
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      game = openCase(game, "p1", caseNumber);
    }
    game = acceptOffer(submitOffer(game, "p2", 20_000), "p1");
    expect(() => openCase(game, "p1", 8)).toThrow("当前阶段");
  });
});
