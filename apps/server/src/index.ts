import "dotenv/config";
import http from "node:http";
import cors from "cors";
import express from "express";
import { Server, type Socket } from "socket.io";
import { CLIENT_EVENTS, SERVER_EVENTS, type GameState, type SocketResult } from "@deal-go-legend/shared";
import {
  actionSchema,
  caseActionSchema,
  createRoomSchema,
  joinRoomSchema,
  negotiationRequestSchema,
  negotiationResponseSchema,
  offerSchema,
  readySchema,
  reconnectSchema,
  rematchSchema,
  roleSelectSchema
} from "@deal-go-legend/shared/schemas";
import { z } from "zod";
import { MemoryRoomStore, roomPublicState, type RoomRecord } from "./room-store.js";
import { RoomService, toGameError } from "./room-service.js";

const port = Number(process.env.SERVER_PORT ?? 4000);
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:3000";

type Ack<T> = (result: SocketResult<T>) => void;

export function createServer() {
  const app = express();
  app.use(cors({ origin: webOrigin }));
  app.get("/health", (_request, response) => {
    response.json({ ok: true });
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: webOrigin,
      methods: ["GET", "POST"]
    }
  });
  const service = new RoomService(new MemoryRoomStore());

  function ok<T>(ack: Ack<T> | undefined, data: T): void {
    ack?.({ ok: true, data });
  }

  function fail<T>(socket: Socket, ack: Ack<T> | undefined, error: unknown): void {
    const gameError = toGameError(error);
    console.warn(`[${gameError.code}] ${gameError.message}`);
    ack?.({ ok: false, error: gameError });
    socket.emit(SERVER_EVENTS.SERVER_ERROR, gameError);
  }

  function broadcastRoom(room: RoomRecord): void {
    for (const player of room.players) {
      if (player.socketId) {
        const state = roomPublicState(room, player.id);
        io.to(player.socketId).emit(SERVER_EVENTS.ROOM_STATE, state);
        io.to(player.socketId).emit(SERVER_EVENTS.GAME_STATE, state);
      }
    }
  }

  function handle<I, O>(
    socket: Socket,
    schema: z.ZodType<I>,
    ack: Ack<O> | undefined,
    input: unknown,
    action: (data: I) => O | { room: RoomRecord; state: O }
  ): void {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      fail(socket, ack, { code: "BAD_REQUEST", message: parsed.error.issues[0]?.message ?? "请求格式无效" });
      return;
    }
    try {
      const result = action(parsed.data);
      if (typeof result === "object" && result !== null && "room" in result && "state" in result) {
        ok(ack, result.state as O);
        broadcastRoom(result.room);
      } else {
        ok(ack, result as O);
      }
    } catch (error) {
      fail(socket, ack, error);
    }
  }

  io.on("connection", (socket) => {
    socket.on(CLIENT_EVENTS.ROOM_CREATE, (input: unknown, ack?: Ack<{ roomCode: string; playerId: string; token: string; state: GameState }>) => {
      handle(socket, createRoomSchema, ack, input, (data) => {
        const result = service.createRoom(
          data.nickname,
          socket.id,
          data.preferredRole,
          data.mode,
          data.bankerDifficulty,
          data.bankerPersonality,
          data.targetScoreDiff ?? null,
          data.rules
        );
        socket.join(result.room.code);
        return {
          roomCode: result.room.code,
          playerId: result.playerId,
          token: result.token,
          state: result.state
        };
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_JOIN, (input: unknown, ack?: Ack<{ roomCode: string; playerId: string; token: string; state: GameState }>) => {
      handle(socket, joinRoomSchema, ack, input, (data) => {
        const result = service.joinRoom(data.roomCode, data.nickname, socket.id, data.token, data.preferredRole);
        socket.join(result.room.code);
        broadcastRoom(result.room);
        return {
          roomCode: result.room.code,
          playerId: result.playerId,
          token: result.token,
          state: result.state
        };
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_RECONNECT, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, reconnectSchema, ack, input, (data) => {
        const result = service.reconnect(data.roomCode, data.playerId, data.token, socket.id);
        socket.join(result.room.code);
        return result;
      });
    });

    socket.on(CLIENT_EVENTS.ROLE_SELECT, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, roleSelectSchema, ack, input, (data) => service.selectRole(socket.id, data.actionId, data.role));
    });

    socket.on(CLIENT_EVENTS.ROLE_RANDOMIZE, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, actionSchema, ack, input, (data) => service.randomizeRoles(socket.id, data.actionId));
    });

    socket.on(CLIENT_EVENTS.PLAYER_READY, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, readySchema, ack, input, (data) => service.setReady(socket.id, data.actionId, data.ready));
    });

    socket.on(CLIENT_EVENTS.GAME_START, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, actionSchema, ack, input, (data) => service.startGame(socket.id, data.actionId));
    });

    socket.on(CLIENT_EVENTS.CHOOSE_PERSONAL_CASE, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, caseActionSchema, ack, input, (data) => service.choosePersonalCase(socket.id, data.actionId, data.caseNumber));
    });

    socket.on(CLIENT_EVENTS.OPEN_CASE, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, caseActionSchema, ack, input, (data) => service.openCase(socket.id, data.actionId, data.caseNumber));
    });

    socket.on(CLIENT_EVENTS.SUBMIT_OFFER, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, offerSchema, ack, input, (data) => service.submitOffer(socket.id, data.actionId, data.amount));
    });

    socket.on(CLIENT_EVENTS.ACCEPT_OFFER, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, actionSchema, ack, input, (data) => service.acceptOffer(socket.id, data.actionId));
    });

    socket.on(CLIENT_EVENTS.REJECT_OFFER, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, actionSchema, ack, input, (data) => service.rejectOffer(socket.id, data.actionId));
    });

    socket.on(CLIENT_EVENTS.REQUEST_NEGOTIATION, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, negotiationRequestSchema, ack, input, (data) => service.requestNegotiation(socket.id, data.actionId, data.amount));
    });

    socket.on(CLIENT_EVENTS.RESPOND_NEGOTIATION, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, negotiationResponseSchema, ack, input, (data) => service.respondToNegotiation(socket.id, data.actionId, data.accepted));
    });

    socket.on(CLIENT_EVENTS.REQUEST_REMATCH, (input: unknown, ack?: Ack<GameState>) => {
      handle(socket, rematchSchema, ack, input, (data) => service.rematch(socket.id, data.actionId, data.mode));
    });

    socket.on(CLIENT_EVENTS.ROOM_LEAVE, () => {
      const room = service.leave(socket.id);
      if (room) {
        broadcastRoom(room);
        socket.leave(room.code);
      }
    });

    socket.on("disconnect", () => {
      const room = service.disconnect(socket.id);
      if (room) {
        broadcastRoom(room);
        socket.to(room.code).emit(SERVER_EVENTS.PLAYER_DISCONNECTED);
      }
    });
  });

  const cleanupTimer = setInterval(() => service.cleanup(), 60_000);
  cleanupTimer.unref();

  return { app, httpServer, io, service };
}

if (process.env.NODE_ENV !== "test") {
  const { httpServer } = createServer();
  httpServer.listen(port, () => {
    console.log(`DealGoLegend server listening on http://localhost:${port}`);
  });
}
