import { useEffect, useRef } from "react";
import { UNIQUE_ROLES, FACTION_NAMES, type Faction } from "@ninja-night/protocol";
import { CardFace } from "./components";

export function Guide({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const roles = [...UNIQUE_ROLES].sort((a, b) =>
    ["spy", "mystic", "trickster", "blind-assassin", "shinobi", "reaction", "reveal"].indexOf(a.stage) -
    ["spy", "mystic", "trickster", "blind-assassin", "shinobi", "reaction", "reveal"].indexOf(b.stage));
  return <dialog ref={dialog} className="guide" onCancel={close} aria-label="规则与卡牌图鉴">
    <div className="guide-header">
      <h1>规则与卡牌图鉴</h1>
      <button className="button secondary" onClick={close}>返回</button>
    </div>
    <div className="guide-body">
      <h2>一夜如何度过</h2>
      <ol className="instructions">
        <li><b>秘密身份</b>每轮重新分配阵营。莲族和鹤族人数相等，奇数局另有一名浪人。阶位数字越小越高。</li>
        <li><b>两次轮选</b>从三张牌里留一张，另两张向左传递。再从收到的两张里留一张，最后一张暗置弃牌堆。</li>
        <li><b>夜间行动</b>密探、秘术师、诡术师、盲刺客、影忍依次行动。每个阶段同时决定亮牌，按编号从小到大执行。跳过的牌当轮不能补打。</li>
        <li><b>讨论与出局</b>允许说谎、结盟。出局后仍能发言，未执行的行动失效。出局者的身份保持秘密，已公开的身份除外。</li>
        <li><b>揭示与发奖</b>存活者翻开身份。两族从最高存活阶位开始逐项比较，胜方全员各得一枚标记，包括出局者。完全平局则仅存活者各得一枚。浪人存活就得一枚。</li>
        <li><b>个人胜利</b>每枚荣誉标记值 2、3 或 4 点，点数只对持有者可见。轮末发奖后达到 10 点的玩家公开标记。最高分获胜，同分共享胜利。</li>
      </ol>
      <details>
        <summary>特殊情况与计时</summary>
        <p>易形者可选自己，双方即使未交换也会失去自由查看当前身份的权限。其他技能仍可查验或公开该牌。历史情报记录的是查验当时的信息。</p>
        <p>掘墓人可以立即打出已过阶段的普通牌。若保留，必须等尚未经过的阶段或编号。反应牌与策士按自身触发条件使用。</p>
        <p>灵商可交换未查看过的标记。窃贼比较标记数量。镜僧与殉道者可同时使用，先获得荣誉再反杀。裁决者与反杀不触发反应。</p>
        <p>荣誉池有 10 枚 2 点、15 枚 3 点、10 枚 4 点标记。用尽后启用 5 枚备用标记，仍不足时按初始比例补充。</p>
        <p>行动超时会随机执行必须选择，跳过亮牌和可选效果。开启计时后，反应限时 12 秒，结算确认限时 25 秒。持续离线 90 秒的玩家会自动行动。全员离线时游戏暂停。</p>
      </details>
      <h2>忍者牌 · 33 张</h2>
      <div className="catalog-grid">
        {roles.map(card => <article className="ninja-card catalog-card" key={card.id}>
          <CardFace id={card.id} catalog/>
        </article>)}
      </div>
      <h2>秘密阵营牌 · 11 张</h2>
      <div className="house-showcase">
        {(["lotus", "crane", "ronin"] as Faction[]).map(faction =>
          <article className={`house-card ${faction}-card`} key={faction}>
            <img src={`/art/${faction}.png`} alt=""/>
            <strong>{FACTION_NAMES[faction]}</strong>
            <span>{faction === "ronin" ? "独立身份" : "1–5 阶"}</span>
          </article>)}
        <p className="catalog-notes">4 人局每族使用 1、2 阶。每增加两人，两族各增加一个阶位。5、7、9、11 人局额外加入浪人。</p>
      </div>
    </div>
  </dialog>;
}
