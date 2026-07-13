import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { io as Client, type Socket as ClientSocket } from "socket.io-client";
import { CLIENT_EVENTS, type GameState, type SocketResult } from "@deal-go-legend/shared";
import { createServer } from "./index.js";

let url = "";
let closeServer: (() => Promise<void>) | null = null;

function emitAck<T>(socket: ClientSocket, eventName: string, payload: unknown): Promise<SocketResult<T>> {
  return new Promise((resolve) => {
    socket.emit(eventName, payload, (result: SocketResult<T>) => resolve(result));
  });
}

interface AuthResult {
  roomCode: string;
  playerId: string;
  token: string;
  state: GameState;
}

function actionId(label: string): string {
  return `${label}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

beforeEach(async () => {
  const { httpServer, io } = createServer();
  await new Promise<void>((resolve) => {
    httpServer.listen(0, () => resolve());
  });
  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("test server did not bind to a port");
  }
  url = `http://localhost:${address.port}`;
  closeServer = async () => {
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  };
});

afterEach(async () => {
  if (closeServer) {
    await closeServer();
    closeServer = null;
  }
});

describe("socket server", () => {
  it("runs a two-player room through the first offer and reconnects without leaking hidden cases", async () => {
    const creator = Client(url);
    const joiner = Client(url);
    const created = await emitAck<AuthResult>(creator, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "Alice",
      preferredRole: "contestant"
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const joined = await emitAck<AuthResult>(joiner, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "Bob",
      preferredRole: "banker"
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const readyA = await emitAck<GameState>(creator, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("ready-a"), ready: true });
    const readyB = await emitAck<GameState>(joiner, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("ready-b"), ready: true });
    expect(readyA.ok).toBe(true);
    expect(readyB.ok).toBe(true);

    const started = await emitAck<GameState>(creator, CLIENT_EVENTS.GAME_START, { actionId: actionId("start") });
    expect(started.ok && started.data.phase).toBe("CHOOSING_PERSONAL_CASE");
    expect(JSON.stringify(started)).not.toContain("caseValues");

    const illegal = await emitAck<GameState>(joiner, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId("illegal-open"), caseNumber: 2 });
    expect(illegal.ok).toBe(false);

    const chosen = await emitAck<GameState>(creator, CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, { actionId: actionId("personal"), caseNumber: 1 });
    expect(chosen.ok && chosen.data.phase).toBe("OPENING_CASES");

    let lastState: GameState | null = null;
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      const opened = await emitAck<GameState>(creator, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId(`open-${caseNumber}`), caseNumber });
      expect(opened.ok).toBe(true);
      if (opened.ok) lastState = opened.data;
    }
    expect(lastState?.phase).toBe("WAITING_FOR_BANKER_OFFER");

    const offer = await emitAck<GameState>(joiner, CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId("offer"), amount: 50_000 });
    expect(offer.ok && offer.data.phase).toBe("WAITING_FOR_CONTESTANT_DECISION");
    const negotiation = await emitAck<GameState>(creator, CLIENT_EVENTS.REQUEST_NEGOTIATION, {
      actionId: actionId("negotiation"),
      amount: 60_000
    });
    expect(negotiation.ok && negotiation.data.phase).toBe("WAITING_FOR_BANKER_NEGOTIATION_RESPONSE");
    const negotiationAccepted = await emitAck<GameState>(joiner, CLIENT_EVENTS.RESPOND_NEGOTIATION, {
      actionId: actionId("negotiation-accept"),
      accepted: true
    });
    expect(negotiationAccepted.ok && negotiationAccepted.data.currentOffer).toBe(60_000);
    const reject = await emitAck<GameState>(creator, CLIENT_EVENTS.REJECT_OFFER, { actionId: actionId("reject") });
    expect(reject.ok && reject.data.phase).toBe("OPENING_CASES");

    creator.disconnect();
    const creatorReconnect = Client(url);
    const reconnected = await emitAck<GameState>(creatorReconnect, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode: created.data.roomCode,
      playerId: created.data.playerId,
      token: created.data.token
    });
    expect(reconnected.ok && reconnected.data.roomCode).toBe(created.data.roomCode);
    expect(JSON.stringify(reconnected)).not.toContain("caseValues");

    creatorReconnect.disconnect();
    joiner.disconnect();
  });

  it("can randomly assign roles", async () => {
    const first = Client(url);
    const second = Client(url);
    const created = await emitAck<AuthResult>(first, CLIENT_EVENTS.ROOM_CREATE, { nickname: "A" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = await emitAck<AuthResult>(second, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "B"
    });
    expect(joined.ok).toBe(true);
    const randomized = await emitAck<GameState>(first, CLIENT_EVENTS.ROLE_RANDOMIZE, { actionId: actionId("random") });
    expect(randomized.ok).toBe(true);
    if (randomized.ok) {
      expect(randomized.data.players.map((player) => player.role).sort()).toEqual(["banker", "contestant"]);
    }
    first.disconnect();
    second.disconnect();
  });

  it("does not attach one socket to two player identities during reconnect", async () => {
    const first = Client(url);
    const second = Client(url);
    const created = await emitAck<AuthResult>(first, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "First",
      preferredRole: "contestant"
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = await emitAck<AuthResult>(second, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "Second",
      preferredRole: "banker"
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const switchedIdentity = await emitAck<GameState>(first, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode: created.data.roomCode,
      playerId: joined.data.playerId,
      token: joined.data.token
    });
    expect(switchedIdentity.ok).toBe(true);
    if (switchedIdentity.ok) {
      expect(switchedIdentity.data.players.find((player) => player.id === joined.data.playerId)?.isYou).toBe(true);
      expect(switchedIdentity.data.players.find((player) => player.id === created.data.playerId)?.connected).toBe(false);
    }

    first.disconnect();
    second.disconnect();
  });

  it("uses custom room rules and can keep roles between games", async () => {
    const contestant = Client(url);
    const banker = Client(url);
    const rules = {
      prizeValues: [1, 100, 500, 1_000, 5_000, 10_000],
      casesPerRound: [2, 1, 1],
      negotiationLimit: 0,
      autoSwapRoles: false
    };
    const created = await emitAck<AuthResult>(contestant, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "Custom contestant",
      preferredRole: "contestant",
      rules
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.state.rules).toEqual(rules);

    const joined = await emitAck<AuthResult>(banker, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "Custom banker",
      preferredRole: "banker"
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    await emitAck<GameState>(contestant, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("custom-ready-a"), ready: true });
    await emitAck<GameState>(banker, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("custom-ready-b"), ready: true });
    const started = await emitAck<GameState>(contestant, CLIENT_EVENTS.GAME_START, { actionId: actionId("custom-start") });
    expect(started.ok && started.data.unopenedCaseNumbers).toHaveLength(6);
    await emitAck<GameState>(contestant, CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, { actionId: actionId("custom-personal"), caseNumber: 1 });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId("custom-open-2"), caseNumber: 2 });
    const opened = await emitAck<GameState>(contestant, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId("custom-open-3"), caseNumber: 3 });
    expect(opened.ok && opened.data.phase).toBe("WAITING_FOR_BANKER_OFFER");
    await emitAck<GameState>(banker, CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId("custom-offer"), amount: 500 });
    const negotiation = await emitAck<GameState>(contestant, CLIENT_EVENTS.REQUEST_NEGOTIATION, {
      actionId: actionId("custom-negotiation"),
      amount: 600
    });
    expect(negotiation.ok).toBe(false);
    const accepted = await emitAck<GameState>(contestant, CLIENT_EVENTS.ACCEPT_OFFER, { actionId: actionId("custom-accept") });
    expect(accepted.ok && accepted.data.phase).toBe("GAME_OVER");

    const previousContestantId = created.data.playerId;
    await emitAck<GameState>(contestant, CLIENT_EVENTS.REQUEST_REMATCH, { actionId: actionId("custom-rematch-a"), mode: "random" });
    const rematched = await emitAck<GameState>(banker, CLIENT_EVENTS.REQUEST_REMATCH, { actionId: actionId("custom-rematch-b"), mode: "random" });
    expect(rematched.ok && rematched.data.unopenedCaseNumbers).toHaveLength(6);
    if (rematched.ok) {
      expect(rematched.data.players.find((player) => player.id === previousContestantId)?.role).toBe("contestant");
      expect(rematched.data.rules).toEqual(rules);
    }

    contestant.disconnect();
    banker.disconnect();
  });

  it("auto-generates banker offers in single-player mode without leaking hidden cases", async () => {
    const player = Client(url);
    const created = await emitAck<AuthResult>(player, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "Solo",
      mode: "SINGLE_PLAYER",
      bankerDifficulty: "normal",
      bankerPersonality: "showman"
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const ready = await emitAck<GameState>(player, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("solo-ready"), ready: true });
    expect(ready.ok).toBe(true);
    const started = await emitAck<GameState>(player, CLIENT_EVENTS.GAME_START, { actionId: actionId("solo-start") });
    expect(started.ok && started.data.mode).toBe("SINGLE_PLAYER");
    const chosen = await emitAck<GameState>(player, CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, { actionId: actionId("solo-personal"), caseNumber: 1 });
    expect(chosen.ok && chosen.data.phase).toBe("OPENING_CASES");

    let last: GameState | null = null;
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      const opened = await emitAck<GameState>(player, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId(`solo-open-${caseNumber}`), caseNumber });
      expect(opened.ok).toBe(true);
      if (opened.ok) last = opened.data;
    }

    expect(last?.phase).toBe("WAITING_FOR_CONTESTANT_DECISION");
    expect(last?.currentOffer).toEqual(expect.any(Number));
    expect(last?.currentBankerMessage).toEqual(expect.any(String));
    expect(last?.offerHistory).toHaveLength(1);
    expect(JSON.stringify(last)).not.toContain("caseValues");

    const requestedAmount = (last?.currentOffer ?? 0) + 100;
    const negotiation = await emitAck<GameState>(player, CLIENT_EVENTS.REQUEST_NEGOTIATION, {
      actionId: actionId("solo-negotiation"),
      amount: requestedAmount
    });
    expect(negotiation.ok).toBe(true);
    if (negotiation.ok) {
      expect(negotiation.data.negotiationsUsed).toBe(1);
      expect(negotiation.data.pendingNegotiation).toBeNull();
      expect(negotiation.data.negotiationHistory).toHaveLength(1);
      expect(negotiation.data.phase).not.toBe("WAITING_FOR_BANKER_NEGOTIATION_RESPONSE");
    }

    const manualOffer = await emitAck<GameState>(player, CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId("solo-manual-offer"), amount: 100 });
    expect(manualOffer.ok).toBe(false);
    player.disconnect();
  });

  it("records round scores and alternates roles after both players are ready", async () => {
    const contestant = Client(url);
    const banker = Client(url);
    const created = await emitAck<AuthResult>(contestant, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "Contestant",
      preferredRole: "contestant"
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = await emitAck<AuthResult>(banker, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "Banker",
      preferredRole: "banker"
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    await emitAck<GameState>(contestant, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("score-ready-a"), ready: true });
    await emitAck<GameState>(banker, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("score-ready-b"), ready: true });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.GAME_START, { actionId: actionId("score-start") });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, { actionId: actionId("score-personal"), caseNumber: 1 });
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      await emitAck<GameState>(contestant, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId(`score-open-${caseNumber}`), caseNumber });
    }
    await emitAck<GameState>(banker, CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId("score-offer"), amount: 50_000 });
    const accepted = await emitAck<GameState>(contestant, CLIENT_EVENTS.ACCEPT_OFFER, { actionId: actionId("score-accept") });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;

    const record = accepted.data.series.roundRecords[0];
    expect(record).toBeDefined();
    if (!record) return;
    const previousContestantId = record.contestantPlayerId;
    expect(record.bankerOffer).toBe(50_000);
    const contestantProfit = record.bankerOffer - record.personalCaseValue;
    expect(record.contestantScore).toBe(Math.max(0, contestantProfit));
    expect(record.bankerScore).toBe(Math.max(0, -contestantProfit));
    expect(record.roundScoreDiff).toBe(record.contestantScore - record.bankerScore);

    const firstReady = await emitAck<GameState>(contestant, CLIENT_EVENTS.REQUEST_REMATCH, { actionId: actionId("rematch-a"), mode: "random" });
    expect(firstReady.ok && firstReady.data.phase).toBe("GAME_OVER");
    const secondReady = await emitAck<GameState>(banker, CLIENT_EVENTS.REQUEST_REMATCH, { actionId: actionId("rematch-b"), mode: "random" });
    expect(secondReady.ok && secondReady.data.phase).toBe("CHOOSING_PERSONAL_CASE");
    if (secondReady.ok) {
      expect(secondReady.data.players.map((player) => player.role).sort()).toEqual(["banker", "contestant"]);
      expect(secondReady.data.players.find((player) => player.role === "contestant")?.id).not.toBe(previousContestantId);
      expect(secondReady.data.players.find((player) => player.id === previousContestantId)?.role).toBe("banker");
      expect(secondReady.data.series.roundRecords).toHaveLength(1);
    }

    contestant.disconnect();
    banker.disconnect();
  });

  it("scores final no-deal rounds from final payout minus the last banker offer", async () => {
    const contestant = Client(url);
    const banker = Client(url);
    const created = await emitAck<AuthResult>(contestant, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "Finalist",
      preferredRole: "contestant"
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = await emitAck<AuthResult>(banker, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "Banker",
      preferredRole: "banker"
    });
    expect(joined.ok).toBe(true);

    await emitAck<GameState>(contestant, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("final-ready-a"), ready: true });
    await emitAck<GameState>(banker, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("final-ready-b"), ready: true });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.GAME_START, { actionId: actionId("final-start") });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, { actionId: actionId("final-personal"), caseNumber: 1 });

    let nextCase = 2;
    let state: GameState | null = null;
    while (true) {
      while (!state || state.phase === "OPENING_CASES") {
        const opened = await emitAck<GameState>(contestant, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId(`final-open-${nextCase}`), caseNumber: nextCase });
        expect(opened.ok).toBe(true);
        if (!opened.ok) return;
        state = opened.data;
        nextCase += 1;
      }
      expect(state.phase).toBe("WAITING_FOR_BANKER_OFFER");
      const offer = await emitAck<GameState>(banker, CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId(`final-offer-${nextCase}`), amount: 50_000 });
      expect(offer.ok).toBe(true);
      if (!offer.ok) return;
      const rejected = await emitAck<GameState>(contestant, CLIENT_EVENTS.REJECT_OFFER, { actionId: actionId(`final-reject-${nextCase}`) });
      expect(rejected.ok).toBe(true);
      if (!rejected.ok) return;
      state = rejected.data;
      if (state.phase === "GAME_OVER") break;
    }

    const record = state.series.roundRecords[0];
    expect(record).toBeDefined();
    if (!record) return;
    const contestantProfit = record.personalCaseValue - record.bankerOffer;
    expect(record.endingType).toBe("CASE_VALUE");
    expect(record.contestantScore).toBe(Math.max(0, contestantProfit));
    expect(record.bankerScore).toBe(Math.max(0, -contestantProfit));
    expect(record.contestantScore === 0 || record.bankerScore === 0).toBe(true);

    contestant.disconnect();
    banker.disconnect();
  });

  it("ends the series when the total score difference reaches the configured target", async () => {
    const contestant = Client(url);
    const banker = Client(url);
    const created = await emitAck<AuthResult>(contestant, CLIENT_EVENTS.ROOM_CREATE, {
      nickname: "A",
      preferredRole: "contestant",
      targetScoreDiff: 1
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = await emitAck<AuthResult>(banker, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: created.data.roomCode,
      nickname: "B",
      preferredRole: "banker"
    });
    expect(joined.ok).toBe(true);

    await emitAck<GameState>(contestant, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("target-ready-a"), ready: true });
    await emitAck<GameState>(banker, CLIENT_EVENTS.PLAYER_READY, { actionId: actionId("target-ready-b"), ready: true });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.GAME_START, { actionId: actionId("target-start") });
    await emitAck<GameState>(contestant, CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, { actionId: actionId("target-personal"), caseNumber: 1 });
    for (const caseNumber of [2, 3, 4, 5, 6, 7]) {
      await emitAck<GameState>(contestant, CLIENT_EVENTS.OPEN_CASE, { actionId: actionId(`target-open-${caseNumber}`), caseNumber });
    }
    await emitAck<GameState>(banker, CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId("target-offer"), amount: 0 });
    const accepted = await emitAck<GameState>(contestant, CLIENT_EVENTS.ACCEPT_OFFER, { actionId: actionId("target-accept") });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.data.series.seriesOver).toBe(true);
      expect(accepted.data.series.winnerPlayerId).toEqual(expect.any(String));
    }
    const rematch = await emitAck<GameState>(contestant, CLIENT_EVENTS.REQUEST_REMATCH, { actionId: actionId("target-rematch"), mode: "random" });
    expect(rematch.ok).toBe(false);

    contestant.disconnect();
    banker.disconnect();
  });
});
