"use client";

import { HandCoins, Home, RefreshCcw } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CLIENT_EVENTS, SERVER_EVENTS, type GameState } from "@deal-go-legend/shared";
import { actionId, emitAck, getSocket } from "@/lib/socket";
import { formatMoney, parseMoneyToCents, stats } from "@/lib/money";
import { loadSession } from "@/lib/session";
import { playCaseOpenSound, unlockAudioEffects } from "@/lib/sound-effects";

const activePhases = new Set<GameState["phase"]>([
  "CHOOSING_PERSONAL_CASE",
  "OPENING_CASES",
  "WAITING_FOR_BANKER_OFFER",
  "WAITING_FOR_CONTESTANT_DECISION",
  "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE",
  "FINAL_REVEAL",
  "GAME_OVER"
]);

export default function GamePage() {
  const params = useParams<{ roomCode: string }>();
  const roomCode = params.roomCode.toUpperCase();
  const router = useRouter();
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [offer, setOffer] = useState("");
  const [negotiationAmount, setNegotiationAmount] = useState("");
  const [reconnectComplete, setReconnectComplete] = useState(false);
  const latestVersionRef = useRef(0);
  const openedCountRef = useRef<number | null>(null);
  const me = useMemo(() => state?.players.find((player) => player.isYou), [state]);
  const myRole = me?.role ?? null;
  const openedValues = useMemo(() => new Set(state?.openedCases.map((entry) => entry.value) ?? []), [state]);
  const remainingStats = stats(state?.remainingPrizeValues ?? []);

  function applyState(next: GameState) {
    if (next.version < latestVersionRef.current) return;
    latestVersionRef.current = next.version;

    const previousOpenedCount = openedCountRef.current;
    if (previousOpenedCount !== null && next.openedCases.length > previousOpenedCount) {
      for (const openedCase of next.openedCases.slice(previousOpenedCount)) {
        playCaseOpenSound(openedCase.value);
      }
    }
    openedCountRef.current = next.openedCases.length;
    setState(next);
  }

  useEffect(() => {
    const session = loadSession(roomCode);
    if (!session) {
      setError("没有找到本房间的本地身份，请从首页重新加入。");
      return;
    }
    const socket = getSocket();
    socket.on(SERVER_EVENTS.GAME_STATE, applyState);
    socket.on(SERVER_EVENTS.ROOM_STATE, applyState);
    emitAck<GameState>(CLIENT_EVENTS.ROOM_RECONNECT, session).then((result) => {
      if (result.ok) applyState(result.data);
      else setError(result.error.message);
      setReconnectComplete(true);
    });
    return () => {
      socket.off(SERVER_EVENTS.GAME_STATE, applyState);
      socket.off(SERVER_EVENTS.ROOM_STATE, applyState);
    };
  }, [roomCode]);

  useEffect(() => {
    const unlock = () => unlockAudioEffects();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (reconnectComplete && state && !activePhases.has(state.phase)) {
      router.replace(`/room/${roomCode}`);
    }
  }, [reconnectComplete, roomCode, router, state]);

  async function send(eventName: string, payload: unknown) {
    setPending(true);
    setError(null);
    const result = await emitAck<GameState>(eventName, payload);
    setPending(false);
    if (result.ok) applyState(result.data);
    else setError(result.error.message);
  }

  async function submitBankerOffer() {
    const amount = parseMoneyToCents(offer);
    if (amount === null) {
      setError("报价最多保留两位小数，且不能为负数。");
      return;
    }
    if (!confirm(`确定向参赛者报价 ${formatMoney(amount)} 吗？报价提交后不能撤回。`)) return;
    await send(CLIENT_EVENTS.SUBMIT_OFFER, { actionId: actionId(), amount });
    setOffer("");
  }

  async function chooseDecision(accept: boolean) {
    if (!state || state.currentOffer === null) return;
    const text = accept ? `确定接受 ${formatMoney(state.currentOffer)} 吗？` : `确定拒绝 ${formatMoney(state.currentOffer)} 吗？`;
    if (!confirm(text)) return;
    await send(accept ? CLIENT_EVENTS.ACCEPT_OFFER : CLIENT_EVENTS.REJECT_OFFER, { actionId: actionId() });
  }

  async function submitNegotiation() {
    if (!state || state.currentOffer === null) return;
    const amount = parseMoneyToCents(negotiationAmount);
    if (amount === null || amount <= state.currentOffer) {
      setError(`讨价还价金额必须高于当前报价 ${formatMoney(state.currentOffer)}。`);
      return;
    }
    if (!confirm(`本局剩余 ${Math.max(0, state.rules.negotiationLimit - state.negotiationsUsed)} 次讨价还价机会。若银行家拒绝，本轮报价将失效并直接进入下一轮。确定要求 ${formatMoney(amount)} 吗？`)) return;
    await send(CLIENT_EVENTS.REQUEST_NEGOTIATION, { actionId: actionId(), amount });
    setNegotiationAmount("");
  }

  async function respondToNegotiation(accepted: boolean) {
    const request = state?.pendingNegotiation;
    if (!request) return;
    const message = accepted
      ? `确定接受参赛者提出的 ${formatMoney(request.requestedAmount)} 吗？`
      : "确定拒绝吗？拒绝后本轮报价立即失效，参赛者将继续开箱。";
    if (!confirm(message)) return;
    await send(CLIENT_EVENTS.RESPOND_NEGOTIATION, { actionId: actionId(), accepted });
  }

  if (!state) {
    return (
      <main className="shell panel stack">
        <h1 className="brand">DealGoLegend</h1>
        <p className="muted">赌狗传奇</p>
        <p>{error ?? "正在恢复对局…"}</p>
        {error ? <Link className="btn" href="/">返回首页</Link> : null}
      </main>
    );
  }

  const openedByCase = new Map(state.openedCases.map((entry) => [entry.caseNumber, entry.value]));
  const caseNumbers = state.unopenedCaseNumbers.length > 0 ? Array.from({ length: state.rules.prizeValues.length }, (_, index) => index + 1) : [];
  const canChoosePersonal = myRole === "contestant" && state.phase === "CHOOSING_PERSONAL_CASE";
  const canOpen = myRole === "contestant" && state.phase === "OPENING_CASES";
  const canOffer = myRole === "banker" && state.phase === "WAITING_FOR_BANKER_OFFER";
  const canDecide = myRole === "contestant" && state.phase === "WAITING_FOR_CONTESTANT_DECISION";
  const negotiationsRemaining = Math.max(0, state.rules.negotiationLimit - state.negotiationsUsed);
  const canNegotiate = canDecide && negotiationsRemaining > 0;
  const negotiationPending = state.phase === "WAITING_FOR_BANKER_NEGOTIATION_RESPONSE" ? state.pendingNegotiation : null;
  const currentOffer = state.currentOffer;
  const currentOfferRatio =
    currentOffer !== null && remainingStats.avg > 0 ? Math.round((currentOffer / remainingStats.avg) * 100) : null;
  const prizesAboveOffer =
    currentOffer === null ? null : state.remainingPrizeValues.filter((value) => value > currentOffer).length;

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1 className="brand">DealGoLegend · {roomCode}</h1>
          <span className="muted">赌狗传奇 · 你是 {myRole === "contestant" ? "参赛者" : myRole === "banker" ? "银行家" : "未分配"}</span>
        </div>
        <Link className="btn row" href={`/room/${roomCode}`}><Home size={18} /> 房间</Link>
      </header>

      <section className="game-grid">
        <aside className="panel stack">
          <h2>奖金板</h2>
          <div className="prize-board">
            {state.rules.prizeValues.map((value) => (
              <div className={`prize ${openedValues.has(value) ? "gone" : ""}`} key={value}>
                {formatMoney(value)}
              </div>
            ))}
          </div>
        </aside>

        <section className="panel stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h2>第 {state.roundIndex + 1} 轮 · {phaseText(state.phase)}</h2>
              <p className="muted">本轮还需打开 {Math.max(0, state.casesToOpenThisRound - state.casesOpenedThisRound)} 个箱子</p>
            </div>
            {state.players.some((player) => !player.connected) ? <p className="error">对方暂时离线，正在等待重新连接……</p> : null}
          </div>
          {error ? <p className="error">{error}</p> : null}

          <div className="case-grid">
            {caseNumbers.map((caseNumber) => {
              const openedValue = openedByCase.get(caseNumber);
              const isPersonal = state.personalCaseNumber === caseNumber;
              const disabled =
                pending ||
                Boolean(openedValue) ||
                (canChoosePersonal ? false : !(canOpen && !isPersonal && state.unopenedCaseNumbers.includes(caseNumber)));
              return (
                <button
                  className={`case ${isPersonal ? "personal" : ""} ${openedValue !== undefined ? "opened" : ""}`}
                  disabled={disabled}
                  key={caseNumber}
                  onClick={() => {
                    unlockAudioEffects();
                    const eventName = canChoosePersonal ? CLIENT_EVENTS.CHOOSE_PERSONAL_CASE : CLIENT_EVENTS.OPEN_CASE;
                    send(eventName, { actionId: actionId(), caseNumber });
                  }}
                >
                  <span>
                    <strong>{caseNumber}</strong>
                    {isPersonal ? <small>你的箱子</small> : null}
                    {openedValue !== undefined ? <small>{formatMoney(openedValue)}</small> : null}
                  </span>
                </button>
              );
            })}
          </div>

          {state.phase === "GAME_OVER" ? <GameOver state={state} onRematch={(mode) => send(CLIENT_EVENTS.REQUEST_REMATCH, { actionId: actionId(), mode })} /> : null}
        </section>

        <aside className="panel stack">
          <h2>银行区</h2>
          <div className="stats-grid">
            <div className="stat"><span>最低</span>{formatMoney(remainingStats.min)}</div>
            <div className="stat"><span>最高</span>{formatMoney(remainingStats.max)}</div>
            <div className="stat"><span>平均</span>{formatMoney(remainingStats.avg)}</div>
            <div className="stat"><span>中位数</span>{formatMoney(remainingStats.median)}</div>
          </div>

          {state.currentOffer !== null ? (
            <div className="offer">
              银行家报价
              <strong>{formatMoney(state.currentOffer)}</strong>
              {state.currentBankerMessage ? <p>{state.currentBankerMessage}</p> : null}
            </div>
          ) : null}

          {state.currentOffer !== null ? (
            <div className="stats-grid">
              <div className="stat"><span>报价率</span>{currentOfferRatio ?? 0}%</div>
              <div className="stat"><span>高于报价</span>{prizesAboveOffer ?? 0} 个</div>
            </div>
          ) : null}

          {state.mode === "TWO_PLAYER" ? (
            <div className="stack">
              <input className="offer-input" value={offer} onChange={(event) => setOffer(event.target.value)} placeholder="输入报价，例如 68000" disabled={!canOffer || pending} />
              <button className="btn primary row" disabled={!canOffer || pending} onClick={submitBankerOffer}>
                <HandCoins size={18} /> 提交报价
              </button>
            </div>
          ) : null}

          {canNegotiate ? (
            <div className="stack">
              <input
                className="offer-input"
                value={negotiationAmount}
                onChange={(event) => setNegotiationAmount(event.target.value)}
                placeholder="输入希望获得的金额"
                disabled={pending}
              />
              <button className="btn" disabled={pending} onClick={submitNegotiation}>
                <HandCoins size={18} /> 讨价还价（剩余 {negotiationsRemaining} 次）
              </button>
            </div>
          ) : null}

          {myRole === "contestant" && state.rules.negotiationLimit > 0 && negotiationsRemaining === 0 && !negotiationPending ? (
            <p className="muted">本局讨价还价机会已经用完。</p>
          ) : null}

          {negotiationPending ? (
            <div className="offer stack">
              <span>讨价还价请求</span>
              <p>原报价：{formatMoney(negotiationPending.originalOffer)}</p>
              <strong>目标金额：{formatMoney(negotiationPending.requestedAmount)}</strong>
              {myRole === "banker" ? (
                <div className="row">
                  <button className="btn primary" disabled={pending} onClick={() => respondToNegotiation(true)}>接受</button>
                  <button className="btn danger" disabled={pending} onClick={() => respondToNegotiation(false)}>拒绝并进入下一轮</button>
                </div>
              ) : (
                <p className="muted">等待银行家回应……</p>
              )}
            </div>
          ) : null}

          {canDecide ? (
            <div className="row">
              <button className="btn primary" disabled={pending} onClick={() => chooseDecision(true)}>Deal</button>
              <button className="btn danger" disabled={pending} onClick={() => chooseDecision(false)}>No Deal</button>
            </div>
          ) : null}

          <h3>报价历史</h3>
          <div className="stack">
            {state.offerHistory.length === 0 ? <p className="muted">暂无报价</p> : null}
            {state.offerHistory.map((record, index) => (
              <div className="stat" key={`${record.createdAt}-${index}`}>
                <span>第 {record.roundIndex + 1} 轮 · {record.kind === "NEGOTIATED" ? "讨价还价后" : "银行家报价"} · 剩余 {record.remainingPrizeCount} 个金额</span>
                {formatMoney(record.amount)}
                {record.bankerMessage ? <p className="muted">{record.bankerMessage}</p> : null}
              </div>
            ))}
          </div>
          <ScoreBoard state={state} />
        </aside>
      </section>
    </main>
  );
}

function phaseText(phase: GameState["phase"]): string {
  const map: Record<GameState["phase"], string> = {
    LOBBY: "等待玩家",
    ROLE_SELECTION: "选择角色",
    READY: "准备开始",
    CHOOSING_PERSONAL_CASE: "选择个人箱",
    OPENING_CASES: "开箱",
    WAITING_FOR_BANKER_OFFER: "等待银行家报价",
    WAITING_FOR_CONTESTANT_DECISION: "等待参赛者决定",
    WAITING_FOR_BANKER_NEGOTIATION_RESPONSE: "等待银行家回应讨价还价",
    FINAL_REVEAL: "最终揭晓",
    GAME_OVER: "游戏结束"
  };
  return map[phase];
}

function GameOver({ state, onRematch }: { state: GameState; onRematch: (mode: "keep" | "swap" | "random") => void }) {
  const lastOffer = state.offerHistory[state.offerHistory.length - 1]?.amount ?? null;
  return (
    <div className="offer stack">
      <h2>游戏结束</h2>
      <p>最终奖金：<strong>{formatMoney(state.finalPayout ?? 0)}</strong></p>
      <p>结束方式：{state.endingType === "DEAL" ? "接受银行家报价" : "坚持到最后获得箱内金额"}</p>
      {state.endingType === "DEAL" ? <p>你接受了 {formatMoney(state.finalPayout ?? 0)}。你的箱子中原本有 {formatMoney(state.personalCaseValue ?? 0)}。</p> : null}
      {lastOffer !== null ? <p>最后一次报价：{formatMoney(lastOffer)}</p> : null}
      {state.series.seriesOver ? (
        <p className="error">系列赛结束：{state.series.winnerNickname ?? "领先玩家"} 获胜。</p>
      ) : null}
      <details>
        <summary>全部箱子金额</summary>
        <div className="prize-board" style={{ marginTop: 10 }}>
          {(state.finalCaseValues ?? []).map((entry) => (
            <div className="prize" key={entry.caseNumber}>#{entry.caseNumber} {formatMoney(entry.value)}</div>
          ))}
        </div>
      </details>
      <div className="row">
        <button className="btn primary row" disabled={state.series.seriesOver} onClick={() => onRematch("random")}>
          <RefreshCcw size={18} /> {state.rules.autoSwapRoles ? "准备交换角色重开" : "准备按原角色重开"}
        </button>
      </div>
    </div>
  );
}

function ScoreBoard({ state }: { state: GameState }) {
  const records = state.series.roundRecords;
  return (
    <section className="stack">
      <h3>积分记录</h3>
      {state.series.targetScoreDiff !== null ? (
        <p className="muted">结束积分差：{formatMoney(state.series.targetScoreDiff)}</p>
      ) : null}
      <div className="stack">
        {state.series.totalScores.length === 0 ? <p className="muted">本系列赛暂无积分</p> : null}
        {state.series.totalScores.map((score) => (
          <div className="stat" key={score.playerId}>
            <span>{score.nickname}</span>
            {formatMoney(score.totalScoreAfterRound)}
          </div>
        ))}
      </div>
      <div className="stat">
        <span>总积分差</span>
        {formatMoney(state.series.totalScoreDiff)}
      </div>
      {records.length > 0 ? (
        <details>
          <summary>每局详情</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            {records.map((record) => (
              <div className="stat" key={record.roundNumber}>
                <span>
                  第 {record.roundNumber} 局 · {record.endingType === "DEAL" ? "接受报价" : "坚持到底"}
                </span>
                <p>参赛者：{record.contestantNickname}，银行家：{record.bankerNickname}</p>
                <p>报价：{formatMoney(record.bankerOffer)}，个人箱：{formatMoney(record.personalCaseValue)}</p>
                <p>本局差值：{formatMoney(record.roundScoreDiff)}，总差值：{formatMoney(record.totalScoreDiffAfterRound)}</p>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
