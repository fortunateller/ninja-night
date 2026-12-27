import { useState, type CSSProperties } from "react";
import {
  CARDS_BY_ID, NIGHT_STAGES, STAGE_NAMES, cardLabel, houseLabel,
  type GamePrompt, type GameView, type PublicSeat,
} from "@ninja-night/protocol";
import { Avatar, CardFace, Identity, playerName, RecordPanel, seatNumber, Timer } from "./components";
import { Result } from "./result";
import type { RoomSession } from "./session";

type MatchView = GameView & { match: NonNullable<GameView["match"]> };
type PlaySession = RoomSession & { view: MatchView };
interface Controls {
  prompt: GamePrompt | null;
  selected: string[];
  choose: (id: string) => void;
  submit: (ids: string[]) => void;
  disabled: boolean;
}

function PromptButtons({ controls }: { controls: Controls }) {
  const { prompt, disabled, selected, submit } = controls;
  if (!prompt) return null;
  const optional = prompt.min === 0 && prompt.emptyLabel;
  const canSubmit = selected.length >= prompt.min && selected.length <= prompt.max;
  return <div className="prompt-buttons">
    {optional && <button className={`button ${selected.length ? "secondary" : "primary"}`} disabled={disabled} onClick={() => submit([])}>{prompt.emptyLabel}</button>}
    {(!optional || selected.length > 0) && <button className="button primary" disabled={disabled || !canSubmit} onClick={() => submit(selected)}>{prompt.submitLabel}<span className="arrow"/></button>}
  </div>;
}

function Draft({ session, controls }: { session: PlaySession; controls: Controls }) {
  const { me, match, room } = session.view;
  const { prompt, selected, choose, disabled } = controls;
  const first = match.draftStep === 1;
  const own = room.seats.findIndex(seat => seat.id === me.id);
  const left = room.seats[(own + 1) % room.seats.length];
  const right = room.seats[(own - 1 + room.seats.length) % room.seats.length];
  const kept = [...me.hand.map(card => card.id), ...(me.draftSelected ? [me.draftSelected] : [])];
  return <div className="draft-layout">
    <section className="draft-board">
      <div className="draft-deal">
        <span>{first ? "你的 3 张忍者牌" : `来自 ${seatNumber(right.number)} · ${right.name} 的 2 张牌`}</span>
        <span className="lock-label"><i className="lock-icon"/> 仅自己可见</span>
      </div>
      <div className={`draft-options ${first ? "" : "two"}`}>
        {me.draftPacket.map(id => <button key={id} className="ninja-card draft-option"
          aria-pressed={id === (me.draftSelected ?? selected[0])} disabled={disabled || !prompt} onClick={() => choose(id)}>
          <CardFace id={id}/>
        </button>)}
      </div>
      <div className="draft-action">
        <span>{me.draftSelected ? "已锁定，等待其他玩家" : selected.length ? "已选择 " + cardLabel(selected[0]) : "请选择一张牌"}</span>
        <PromptButtons controls={controls}/>
      </div>
    </section>
    <aside className="draft-side">
      <h2>你的保留牌</h2>
      <p>{first ? "第一轮选择后传牌。" : "保留一张，另一张暗置弃牌堆。"}</p>
      <div className="kept-slots">
        {[0, 1].map(i => <div key={i} className={kept[i] ? "filled" : ""}>
          <img src={kept[i] ? "/art/" + CARDS_BY_ID[kept[i]].art : "/art/back.webp"} alt=""/>
          {kept[i] ? cardLabel(kept[i]) : i === 0 ? "第一张" : "第二张"}
        </div>)}
      </div>
      {first && <div className="pass-flow">
        <Avatar seat={room.seats[own]}/><div><span>向左传给 {seatNumber(left.number)} 号座</span><span className="flow-arrow"/></div><Avatar seat={left}/>
      </div>}
      {first && <p>将剩余两张牌传给 {left.name}。</p>}
      <Identity me={me}/>
    </aside>
  </div>;
}

function PlayerSeat({ seat, view, controls }: { seat: PublicSeat; view: MatchView; controls: Controls }) {
  const { me, room, match } = view;
  const own = seat.id === me.id;
  const count = room.seats.length;
  const angle = (seat.number - room.seats.find(s => s.id === me.id)!.number) * Math.PI * 2 / count;
  const style = {
    "--x": 50 - 39 * Math.sin(angle) + "%",
    "--y": 50 + 37 * Math.cos(angle) + "%",
  } as CSSProperties;
  const target = controls.prompt?.kind === "targets" && controls.prompt.options.some(o => o.playerId === seat.id);
  const selected = controls.selected.includes(seat.id);
  const status = !seat.alive ? "出局" : match.activePlayerId === seat.id ? "行动中" : seat.submitted ? "已锁定" : "";
  const active = match.activePlayerId === seat.id;
  const className = ["seat", own && "seat-self", selected && "selected", !seat.alive && "dead", active && "active-seat", target && "targetable"].filter(Boolean).join(" ");
  const content = <>
    <Avatar seat={seat}/>
    <span className="seat-text">
      <small>{seatNumber(seat.number)}{own && " · 你"}{!seat.connected && " · 离线"}{status && " · " + status}</small>
      <strong title={seat.name}>{seat.name}</strong>
      <span><i className="honor-icon"/> {seat.honorCount} 枚{seat.publicHouse && " · " + houseLabel(seat.publicHouse)}</span>
    </span>
  </>;
  return target ? <button className={className} style={style} aria-pressed={selected} onClick={() => controls.choose(seat.id)} disabled={controls.disabled}>{content}</button>
    : <div className={className} style={style}>{content}</div>;
}

function Hand({ view, controls }: { view: MatchView; controls: Controls }) {
  const { me, match } = view;
  const { prompt, selected, choose, disabled } = controls;
  const active = match.activeCardId && me.revealedCards.includes(match.activeCardId) ? match.activeCardId : null;
  const cards = [...(active ? [{ id: active, skipped: false }] : []), ...me.hand];
  return <div className="hand-block">
    <div className="section-label"><span>我的忍者牌</span><span>手牌 {me.hand.length} 张</span></div>
    <div className="hand-cards">
      {cards.map(({ id, skipped }) => {
        const card = CARDS_BY_ID[id];
        const selectable = prompt?.options.some(option => option.cardId === id);
        const note = active === id ? "已亮出 · 结算中" : skipped ? "已跳过" : selectable ? "可亮出" :
          card.stage === "reaction" ? "受袭时可用" : card.stage === "reveal" ? "轮末揭示" : STAGE_NAMES[card.stage] + "阶段";
        const face = <CardFace id={id} compact note={note}/>;
        return selectable ?
          <button className="ninja-card small-card" key={id} disabled={disabled} aria-pressed={selected.includes(id)}
            title={card.description} onClick={() => choose(id)}>{face}</button> :
          <article className={`ninja-card small-card ${active === id ? "playing" : ""} ${skipped ? "skipped" : ""}`} key={id} title={card.description}>{face}</article>;
      })}
      {!cards.length && <p>手牌已用完</p>}
    </div>
  </div>;
}

function ActionPanel({ view, controls }: { view: MatchView; controls: Controls }) {
  const { match, me } = view;
  const { prompt, selected, choose, disabled } = controls;
  const lastIntel = me.intelligence.filter(item => item.round === match.round).slice(-2);
  const recent = prompt?.evidence ?? lastIntel.map(item => item.text);
  const targets = prompt?.kind === "targets";
  const choices = prompt && !targets && !["commit", "reaction"].includes(prompt.kind);
  return <section className="current-action" aria-label="技能结算">
    <div className="section-label">
      <span>{prompt ? "你的行动" : "等待结算"}</span>
      <span>{prompt?.cardId ? cardLabel(prompt.cardId) : match.window === "mastermind" ? "身份揭示" : match.nightStage && STAGE_NAMES[match.nightStage]}</span>
    </div>
    {prompt ? <>
      <p>{prompt.description}</p>
      {targets && <strong className="chosen-target">{selected.length ? selected.map(id => playerName(view, id)).join("、") : "请点击桌面座位"}</strong>}
      {choices && <div className="choices">
        {prompt.options.map(option => <button key={option.id} className="button secondary" aria-pressed={selected.includes(option.id)}
          disabled={disabled} onClick={() => choose(option.id)}>
          {option.cardId && <img src={`/art/${CARDS_BY_ID[option.cardId].art}`} alt=""/>}
          {prompt.kind === "tokens" && <img src={`/art/honor-${option.tokenValue ?? 0}.png`} alt=""/>}
          <span>{option.label}{option.tokenValue && " · " + option.tokenValue + " 点"}
            {option.detail && <small>{option.detail}</small>}</span>
        </button>)}
      </div>}
      {!choices && !targets && prompt.options.map(option =>
        <details key={option.id} open={prompt.kind === "reaction"}><summary>{option.label} · 能力说明</summary><p>{option.detail}</p></details>)}
    </> : <p>{view.room.seats.find(s => s.id === me.id)?.alive ? "等待其他玩家完成操作。" : "你已出局，仍可在聊天中发言。"}</p>}
    {recent.length > 0 && <div className="intel-block" aria-live="polite">
      <span className="lock-label"><i className="lock-icon"/> {prompt?.evidence ? "本次查验" : "最近情报"} · 仅你可见</span>
      {recent.map((text, index) => <p key={index}>{text}</p>)}
    </div>}
    <PromptButtons controls={controls}/>
  </section>;
}

function Table({ session, controls }: { session: PlaySession; controls: Controls }) {
  const { view } = session;
  const { match, room, me } = view;
  const { prompt } = controls;
  const current = match.phase === "reveal" ? NIGHT_STAGES.length : NIGHT_STAGES.indexOf(match.nightStage!);
  const active = match.activePlayerId;
  const simultaneous = match.window === "commit" || match.window === "mastermind";
  return <>
    <div className="match-header">
      <div className="match-room"><span className="small-label">房间 <b>{room.code}</b> · {room.seats.length} 人</span><h1>第 {match.round} 夜</h1></div>
      <ol className="phase-track" aria-label="夜间阶段">
        {NIGHT_STAGES.map((stage, index) => <li key={stage} className={`phase ${index === current ? "active" : index < current ? "done" : ""}`} aria-current={index === current ? "step" : undefined}>
          <span className="phase-number">{seatNumber(index + 1)}</span><span>{STAGE_NAMES[stage]}</span><i/>
        </li>)}
      </ol>
      <Timer deadline={match.deadlineAt} offset={session.clockOffset}/>
    </div>
    <div className="game-layout">
      <div className="play-column">
        <section className="table-scene" aria-label="公共桌面">
          <div className="table-line"/>
          <div className="action-center" aria-live="polite">
            <span className="turn-label"><i/>{match.activeCardId && cardLabel(match.activeCardId)} {active ? ` · ${match.window === "reaction" ? "受袭" : "行动"} ${playerName(view, active)}` : "全员同步选择"}</span>
            <h2>{prompt?.title ?? (match.window === "reaction" ? "等待反应" : active ? "等待行动" : match.phase === "reveal" ? "等待身份揭示" : "等待亮牌")}</h2>
            <p>{simultaneous ? `${match.submitted} / ${match.required} 人已锁定` : prompt?.kind === "targets" ? "点击座位指定目标" : match.window === "reaction" ? "等待受袭者回应" : "按编号依次结算"}</p>
            {prompt?.kind === "targets" && controls.selected.length > 0 && <div className="center-target">{controls.selected.map(id => playerName(view, id)).join("、")}</div>}
          </div>
          <div className={`seats ${room.seats.length >= 10 ? "crowded" : ""}`}>
            {room.seats.map(seat => <PlayerSeat key={seat.id} seat={seat} view={view} controls={controls}/>)}
          </div>
          <div className="table-caption"><span className="live-dot"/> {room.seats.filter(s => s.alive).length} 人存活 · 顺时针传牌</div>
        </section>
        <section className={`private-area ${prompt?.kind === "commit" || prompt?.kind === "reaction" ? "pick-hand" : ""}`} aria-label="私人信息与操作">
          <Identity me={me}/>
          <Hand view={view} controls={controls}/>
          <ActionPanel view={view} controls={controls}/>
        </section>
      </div>
      <RecordPanel session={session}/>
    </div>
  </>;
}

function PlayWindow({ session }: { session: PlaySession }) {
  const { view, online, busy, send } = session;
  const { match, me } = view;
  const prompt = me.prompt;
  const [selection, setSelection] = useState<{ promptId: string; ids: string[] } | null>(null);
  const selected = selection?.promptId === prompt?.id ? selection?.ids ?? [] : [];
  function choose(id: string) {
    if (!prompt) return;
    const ids = selected.includes(id) ? selected.filter(value => value !== id)
      : prompt.max === 1 ? [id] : selected.length < prompt.max ? [...selected, id] : selected;
    setSelection({ promptId: prompt.id, ids });
  }
  const controls: Controls = {
    prompt, selected, choose, disabled: !online || busy,
    submit: optionIds => {
      if (prompt) void send({ type: prompt.command, promptId: prompt.id, optionIds });
    },
  };
  if (match.summary) return <Result session={session} buttons={<PromptButtons controls={controls}/>}/>;
  if (match.phase === "draft") return <section className="draft-page">
    <div className="draft-heading">
      <div>
        <span className="small-label">第 {match.round} 夜 · 第 {match.draftStep} 次轮选</span>
        <h1>{prompt?.title ?? "选择已锁定"}</h1>
        <p>{prompt?.description ?? "等待所有玩家完成本次轮选。"}</p>
      </div>
      <div className="draft-status">
        <strong>{match.submitted} / {match.required} <small>已锁定</small></strong>
        <Timer deadline={match.deadlineAt} offset={session.clockOffset}/>
      </div>
    </div>
    <Draft session={session} controls={controls}/>
    <RecordPanel session={session} openChat/>
  </section>;
  return <section className="game-page"><Table session={session} controls={controls}/></section>;
}

export function Game({ session }: { session: RoomSession }) {
  const { match } = session.view;
  if (!match) return null;
  return <PlayWindow session={{ ...session, view: { ...session.view, match } }}/>;
}
