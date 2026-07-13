"use client";

import { io, type Socket } from "socket.io-client";
import type { SocketResult } from "@deal-go-legend/shared";

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4000", {
      autoConnect: true,
      transports: ["websocket", "polling"]
    });
  }
  return socket;
}

export function actionId(): string {
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  return `act_${Array.from(bytes).join("_")}_${Date.now()}`;
}

export function emitAck<T>(eventName: string, payload: unknown): Promise<SocketResult<T>> {
  return new Promise((resolve) => {
    getSocket().timeout(7000).emit(eventName, payload, (error: Error | null, result: SocketResult<T>) => {
      if (error) {
        resolve({ ok: false, error: { code: "TIMEOUT", message: "服务器响应超时" } });
        return;
      }
      resolve(result);
    });
  });
}
