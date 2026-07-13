"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { LogIn, PlusCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { CLIENT_EVENTS } from "@deal-go-legend/shared";
import type { GameState } from "@deal-go-legend/shared";
import { createRoomSchema, joinRoomSchema } from "@deal-go-legend/shared/schemas";
import { emitAck } from "@/lib/socket";
import { saveSession } from "@/lib/session";
import { RulesDialog } from "@/components/RulesDialog";
import { parseMoneyToCents } from "@/lib/money";

const createFormSchema = createRoomSchema.omit({ targetScoreDiff: true }).extend({
  preferredRole: z.enum(["contestant", "banker", "none"]).default("none"),
  targetScore: z.string().default("")
});

const joinFormSchema = joinRoomSchema.omit({ token: true }).extend({
  preferredRole: z.enum(["contestant", "banker", "none"]).default("none")
});

type CreateForm = z.infer<typeof createFormSchema>;
type JoinForm = z.infer<typeof joinFormSchema>;

interface RoomAuthResult {
  roomCode: string;
  playerId: string;
  token: string;
  state: GameState;
}

export default function HomePage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const createForm = useForm<CreateForm>({
    resolver: zodResolver(createFormSchema),
    defaultValues: {
      nickname: "",
      preferredRole: "contestant",
      mode: "SINGLE_PLAYER",
      bankerDifficulty: "normal",
      bankerPersonality: "showman",
      targetScore: ""
    }
  });
  const joinForm = useForm<JoinForm>({
    resolver: zodResolver(joinFormSchema),
    defaultValues: { roomCode: "", nickname: "", preferredRole: "none" }
  });

  async function createRoom(values: CreateForm) {
    setError(null);
    const preferredRole = values.preferredRole === "none" ? undefined : values.preferredRole;
    const targetScoreDiff = values.targetScore.trim() === "" ? undefined : parseMoneyToCents(values.targetScore);
    if (targetScoreDiff === null) {
      setError("结束积分差必须是非负金额，最多两位小数。");
      return;
    }
    const result = await emitAck<RoomAuthResult>(CLIENT_EVENTS.ROOM_CREATE, {
      nickname: values.nickname,
      preferredRole,
      mode: values.mode,
      bankerDifficulty: values.bankerDifficulty,
      bankerPersonality: values.bankerPersonality,
      targetScoreDiff
    });
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    saveSession({ roomCode: result.data.roomCode, playerId: result.data.playerId, token: result.data.token });
    router.push(`/room/${result.data.roomCode}`);
  }

  async function joinRoom(values: JoinForm) {
    setError(null);
    const preferredRole = values.preferredRole === "none" ? undefined : values.preferredRole;
    const result = await emitAck<RoomAuthResult>(CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: values.roomCode,
      nickname: values.nickname,
      preferredRole
    });
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    saveSession({ roomCode: result.data.roomCode, playerId: result.data.playerId, token: result.data.token });
    router.push(`/room/${result.data.roomCode}`);
  }

  return (
    <main className="shell">
      <header className="topbar">
        <h1 className="brand">DealGoLegend</h1>
        <div className="row">
          <span className="muted">赌狗传奇 · 双人实时交易箱游戏</span>
          <RulesDialog />
        </div>
      </header>

      <section className="hero-grid">
        <form className="form-card stack" onSubmit={createForm.handleSubmit(createRoom)}>
          <h2>创建房间</h2>
          <label className="field">
            昵称
            <input {...createForm.register("nickname")} autoComplete="nickname" />
          </label>
          <label className="field">
            模式
            <select {...createForm.register("mode")}>
              <option value="SINGLE_PLAYER">单人参赛者</option>
              <option value="TWO_PLAYER">双人联机</option>
            </select>
          </label>
          <label className="field">
            你的角色
            <select {...createForm.register("preferredRole")}>
              <option value="contestant">参赛者</option>
              <option value="banker">银行家</option>
              <option value="none">稍后选择</option>
            </select>
          </label>
          {createForm.watch("mode") === "SINGLE_PLAYER" ? (
            <>
              <label className="field">
                电脑银行家难度
                <select {...createForm.register("bankerDifficulty")}>
                  <option value="easy">轻松</option>
                  <option value="normal">普通</option>
                  <option value="hard">困难</option>
                  <option value="ruthless">冷酷</option>
                </select>
              </label>
              <label className="field">
                电脑银行家风格
                <select {...createForm.register("bankerPersonality")}>
                  <option value="rational">理性</option>
                  <option value="showman">节目型</option>
                  <option value="adaptive">自适应</option>
                </select>
              </label>
            </>
          ) : null}
          <label className="field">
            结束积分差（可选）
            <input {...createForm.register("targetScore")} placeholder="例如 500000，留空则不限" />
          </label>
          {createForm.formState.errors.nickname ? <span className="error">{createForm.formState.errors.nickname.message}</span> : null}
          <button className="btn primary row" type="submit" disabled={createForm.formState.isSubmitting}>
            <PlusCircle size={18} /> 创建
          </button>
        </form>

        <form className="form-card stack" onSubmit={joinForm.handleSubmit(joinRoom)}>
          <h2>加入房间</h2>
          <label className="field">
            房间码
            <input {...joinForm.register("roomCode")} autoCapitalize="characters" />
          </label>
          <label className="field">
            昵称
            <input {...joinForm.register("nickname")} autoComplete="nickname" />
          </label>
          <label className="field">
            角色偏好
            <select {...joinForm.register("preferredRole")}>
              <option value="none">自动补位</option>
              <option value="contestant">参赛者</option>
              <option value="banker">银行家</option>
            </select>
          </label>
          {joinForm.formState.errors.roomCode ? <span className="error">{joinForm.formState.errors.roomCode.message}</span> : null}
          {joinForm.formState.errors.nickname ? <span className="error">{joinForm.formState.errors.nickname.message}</span> : null}
          <button className="btn primary row" type="submit" disabled={joinForm.formState.isSubmitting}>
            <LogIn size={18} /> 加入
          </button>
        </form>
      </section>
      {error ? <p className="error">{error}</p> : null}
    </main>
  );
}
