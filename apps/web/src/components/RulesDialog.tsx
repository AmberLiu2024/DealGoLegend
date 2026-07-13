"use client";

import { BookOpen, X } from "lucide-react";
import { useState } from "react";

export function RulesDialog() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button className="btn row" type="button" onClick={() => setOpen(true)}>
        <BookOpen size={18} /> 游戏规则
      </button>
      {open ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <section
            aria-modal="true"
            className="modal"
            role="dialog"
            aria-labelledby="rules-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 id="rules-title">游戏规则</h2>
              <button className="icon-btn" type="button" aria-label="关闭规则" onClick={() => setOpen(false)}>
                <X size={20} />
              </button>
            </div>
            <ol className="rules-list">
              <li>两名玩家进入同一房间，一人是参赛者，一人是银行家。</li>
              <li>创建房间时可以使用经典规则，也可以自定义箱子金额、每轮开箱数量、讨价还价次数和是否重开后交换角色。</li>
              <li>参赛者先选择一个个人箱，箱内金额会保密到结算。</li>
              <li>参赛者按轮次打开其他箱子，打开的金额会从奖金板移除。</li>
              <li>每轮开够箱子后，银行家提交一次报价。</li>
              <li>如果本局还有讨价还价机会，参赛者可以要求更高金额；银行家接受后该金额成为新报价，拒绝后本轮报价失效并继续开箱。</li>
              <li>参赛者选择 Deal 接受报价，或 No Deal 继续开箱。</li>
              <li>若拒绝最后报价，参赛者获得个人箱中的金额。</li>
              <li>一局结束后，双方准备即可重开；是否交换角色由房间规则决定。</li>
            </ol>
            <p className="muted">隐藏金额只保存在服务端，任意玩家在结束前都不能提前查看。</p>
          </section>
        </div>
      ) : null}
    </>
  );
}
