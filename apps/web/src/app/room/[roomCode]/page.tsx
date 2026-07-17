"use client";

import { Dices, Play, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CLIENT_EVENTS, SERVER_EVENTS, type GameState, type Role } from "@deal-go-legend/shared";
import { actionId, emitAck, getSocket } from "@/lib/socket";
import { loadSession } from "@/lib/session";
import { RulesDialog } from "@/components/RulesDialog";

const activePhases = new Set(["CHOOSING_PERSONAL_CASE", "OPENING_CASES", "WAITING_FOR_BANKER_OFFER", "WAITING_FOR_CONTESTANT_DECISION", "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE", "FINAL_REVEAL", "GAME_OVER"]);

export default function RoomPage() {
  const params = useParams<{ roomCode: string }>();
  const roomCode = params.roomCode.toUpperCase();
  const router = useRouter();
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const latestVersionRef = useRef(0);
  const me = useMemo(() => state?.players.find((player) => player.isYou), [state]);
  const gameIsActive = Boolean(state && activePhases.has(state.phase));

  useEffect(() => {
    const session = loadSession(roomCode);
    if (!session) {
      setError("没有找到本房间的本地身份，请从首页重新加入。");
      return;
    }
    const socket = getSocket();
    const onState = (next: GameState) => {
      if (next.version < latestVersionRef.current) return;
      latestVersionRef.current = next.version;
      setState(next);
    };
    socket.on(SERVER_EVENTS.ROOM_STATE, onState);
    emitAck<GameState>(CLIENT_EVENTS.ROOM_RECONNECT, session).then((result) => {
      if (result.ok) onState(result.data);
      else setError(result.error.message);
    });
    return () => {
      socket.off(SERVER_EVENTS.ROOM_STATE, onState);
    };
  }, [roomCode]);

  async function send(eventName: string, payload: unknown): Promise<boolean> {
    setPending(true);
    setError(null);
    const result = await emitAck<GameState>(eventName, payload);
    setPending(false);
    if (result.ok) {
      if (result.data.version >= latestVersionRef.current) {
        latestVersionRef.current = result.data.version;
        setState(result.data);
      }
      return true;
    } else {
      setError(result.error.message);
      return false;
    }
  }

  if (error && !state) {
    return (
      <main className="shell panel stack">
        <h1 className="brand">DealGoLegend</h1>
        <p className="muted">赌狗传奇</p>
        <p className="error">{error}</p>
        <Link className="btn" href="/">返回首页</Link>
      </main>
    );
  }

  if (!state) {
    return null;
  }

  return (
    <main className="shell">
      <header className="topbar">
        <h1 className="brand">DealGoLegend · 房间 {roomCode}</h1>
        <div className="row">
          <RulesDialog />
          <Link className="btn" href="/">返回首页</Link>
        </div>
      </header>

      <section className="panel stack">
        <h2>玩家</h2>
        <div className="row">
          {(state?.players ?? []).map((player) => (
            <div className="stat" key={player.id}>
              <span>{player.isYou ? "你" : "对方"} · {player.connected ? "在线" : "离线"}</span>
              <strong>{player.nickname}</strong>
              <p>{player.role ? (player.role === "contestant" ? "参赛者" : "银行家") : "未选择角色"} · {player.ready ? "已准备" : "未准备"}</p>
            </div>
          ))}
        </div>
        {state?.players.some((player) => !player.connected) ? <p className="error">对方暂时离线，正在等待重新连接……</p> : null}
        {error ? <p className="error">{error}</p> : null}
      </section>

      <section className="panel stack" style={{ marginTop: 16 }}>
        <h2>角色与准备</h2>
        {state?.mode === "SINGLE_PLAYER" ? (
          <p className="muted">单人模式：你是参赛者，电脑银行家会在每轮自动报价。</p>
        ) : (
          <div className="row">
            <button className="btn" disabled={pending || Boolean(me?.ready)} onClick={() => send(CLIENT_EVENTS.ROLE_SELECT, { actionId: actionId(), role: "contestant" satisfies Role })}>
              参赛者
            </button>
            <button className="btn" disabled={pending || Boolean(me?.ready)} onClick={() => send(CLIENT_EVENTS.ROLE_SELECT, { actionId: actionId(), role: "banker" satisfies Role })}>
              银行家
            </button>
            <button className="btn row" disabled={pending || (state?.players.length ?? 0) < 2} onClick={() => send(CLIENT_EVENTS.ROLE_RANDOMIZE, { actionId: actionId() })}>
              <Dices size={18} /> 随机分配
            </button>
          </div>
        )}
        <div className="row">
          {gameIsActive ? (
            <Link className="btn primary" href={`/game/${roomCode}`}>进入游戏</Link>
          ) : (
            <>
              <button className="btn primary row" disabled={pending || !me?.role} onClick={() => send(CLIENT_EVENTS.PLAYER_READY, { actionId: actionId(), ready: !me?.ready })}>
                <ShieldCheck size={18} /> {me?.ready ? "取消准备" : "准备"}
              </button>
              <button
                className="btn primary row"
                disabled={pending || state?.phase !== "READY"}
                onClick={() => {
                  send(CLIENT_EVENTS.GAME_START, { actionId: actionId() }).then((started) => {
                    if (started) router.push(`/game/${roomCode}`);
                  });
                }}
              >
                <Play size={18} /> 开始游戏
              </button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
