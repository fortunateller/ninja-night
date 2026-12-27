import type { ReactNode } from "react";
import { FACTION_NAMES, houseLabel } from "@ninja-night/protocol";
import { playerName, RecordPanel, Timer } from "./components";
import type { RoomSession } from "./session";

export function Result({ session, buttons }: { session: RoomSession; buttons: ReactNode }) {
  const { view, online, busy, send } = session;
  const { room, match, me } = view;
  const summary = match!.summary!;
  const { outcome, winners, survivors, claimants, awards } = summary;
  const finished = winners.length > 0;
  const title = outcome === "tie" ? "两族平局" : outcome === "ronin" ? "浪人策士" : FACTION_NAMES[outcome] + "获胜";
  const points = me.newHonor.reduce((sum, token) => sum + token.value, 0);
  const name = (id: string) => playerName(view, id);
  return <section className="result-page">
    <div className={`result-banner ${outcome}`}>
      <img src={outcome === "tie" ? "/art/honor-0.png" : "/art/" + outcome + ".png"} alt=""/>
      <div>
        <span>第 {summary.round} 夜 · {finished ? "最终胜利" : "轮末结算"}</span>
        <h1>{finished ? winners.map(name).join("、") + (winners.length > 1 ? " 共同获胜" : " 获胜") : title}</h1>
        <p>{finished && title + " · "}{summary.reason}</p>
      </div>
      <div className="personal-score">
        <span>你的荣誉</span>
        <strong>{me.score}<small> / 10</small></strong>
        <span className="reward-detail">结算奖励 +{points} 点</span>
        <div className="score-bar"><i style={{ width: Math.min(100, me.score * 10) + "%" }}/></div>
      </div>
    </div>
    <div className="result-grid">
      <section className="survivors">
        {finished && <>
          <h2>达到 10 点的玩家</h2>
          {claimants.map(claim => <div className="claim" key={claim.playerId}>
            <strong>{name(claim.playerId)}</strong>
            <span>{claim.values?.join(" + ")} = {claim.score} 点</span>
            {winners.includes(claim.playerId) && <b>胜者</b>}
          </div>)}
        </>}
        <h2>存活阶位比较</h2>
        {(["lotus", "crane"] as const).map(faction => {
          const players = survivors.filter(s => s.house.faction === faction).sort((a, b) => a.house.rank! - b.house.rank!);
          return <div className="comparison-row" key={faction}>
            <span>{FACTION_NAMES[faction]}</span>
            <div>{players.length ? players.map(p =>
              <span className={`rank-token ${faction}-token`} key={p.playerId}>{p.house.rank} 阶 <small>{name(p.playerId)}</small></span>) : "无存活者"}</div>
            {outcome === faction && <strong className="winner-word">胜出</strong>}
          </div>;
        })}
        {survivors.filter(s => s.house.faction === "ronin").map(p => <p className="ronin-note" key={p.playerId}>
          <img src="/art/ronin.png" alt=""/>浪人 {name(p.playerId)} 存活，独立获得一枚标记。
        </p>)}
        <div className="result-action">
          {finished ? room.hostId === me.id ?
            <button className="button primary" disabled={!online || busy} onClick={() => send({ type: "game.rematch" })}>返回房间再来一局</button>
            : <p>等待房主返回房间。</p> : <>
            <span>{match!.submitted} / {match!.required} 人已准备下一夜</span>
            <Timer deadline={match!.deadlineAt} offset={session.clockOffset}/>
            {buttons}
          </>}
        </div>
      </section>
      <section className="reward-block">
        <h2>荣誉发放</h2>
        <p>只有达到 10 点的玩家需要公开自己的标记点数。</p>
        <table className="reward-table">
          <thead><tr><th>玩家</th><th>当轮结果</th><th>荣誉</th></tr></thead>
          <tbody>{room.seats.map(seat => {
            const own = seat.id === me.id;
            const award = awards.find(a => a.playerId === seat.id);
            const house = seat.publicHouse ?? (own ? me.visibleHouse : null);
            return <tr key={seat.id} className={own ? "my-reward" : ""}>
              <td>{name(seat.id)}{own && " · 你"}</td>
              <td>{house ? houseLabel(house) : "身份未揭示"} · {seat.alive ? "存活" : "出局"}</td>
              <td>{award ? <span className="award">+{award.count} 枚{own && <small>（{points} 点）</small>}</span> : "—"}</td>
            </tr>;
          })}</tbody>
        </table>
      </section>
    </div>
    <RecordPanel session={session}/>
  </section>;
}
