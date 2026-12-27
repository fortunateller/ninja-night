import { useEffect, useRef, useState, type RefObject } from "react";
import { CARDS_BY_ID, FACTION_NAMES, houseLabel, type CardId, type GameView, type MyView, type PublicSeat } from "@ninja-night/protocol";
import type { RoomSession } from "./session";

export const seatNumber = (number: number) => String(number).padStart(2, "0");
export const clock = (time: number) => new Date(time).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit" });

export function Timer({ deadline, offset }: { deadline: number | null; offset: RefObject<number> }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const seconds = deadline ? Math.max(0, Math.ceil((deadline - now - offset.current) / 1000)) : 0;
  return <div className="match-timer">
    <span>本次行动剩余</span>
    <strong className={deadline && seconds <= 10 ? "urgent" : ""}>
      {deadline ? `${seatNumber(Math.floor(seconds / 60))}:${seatNumber(seconds % 60)}` : "不限时"}
    </strong>
  </div>;
}

export function Avatar({ seat }: { seat: PublicSeat }) {
  return <span className={`avatar a${(seat.number - 1) % 7 + 1}`} aria-hidden="true"/>;
}

export function CardFace({ id, compact, note, catalog }: { id: CardId; compact?: boolean; note?: string; catalog?: boolean }) {
  const card = CARDS_BY_ID[id];
  const numbered = card.stage !== "trickster" && card.rank !== null;
  const badge = catalog && numbered ? "1–6" : card.rank ?? (card.stage === "reaction" ? "反" : "揭");
  return <>
    <div className="card-picture">
      <img src={`/art/${card.art}`} alt="" draggable={false}/>
      <span className={`card-rank ${card.rank === null || (catalog && numbered) ? "react-rank" : ""}`}>{badge}</span>
    </div>
    <div className="card-text">
      <strong>{card.name}</strong>
      {catalog && <span className="card-english">{card.english.toUpperCase()}</span>}
      {compact ? <small>{note}</small> : <p>{card.description}</p>}
    </div>
  </>;
}

export function Identity({ me }: { me: MyView }) {
  const house = me.visibleHouse;
  return <div className="identity-block">
    <div className="section-label"><span>我的身份</span><span className="lock-label"><i className="lock-icon"/> 私有</span></div>
    <div className={`house-card mini-house ${house?.faction ?? "hidden"}-card`}>
      <img src={house ? `/art/${house.faction}.png` : "/art/back.webp"} alt=""/>
      <strong>{house ? FACTION_NAMES[house.faction] : "身份未知"}</strong>
      <span>{house ? house.rank ? house.rank + " 阶" : "独立阵营" : "初始 " + houseLabel(me.initialHouse!)}</span>
      <div className="house-score">荣誉 <b>{me.score}</b> / 10</div>
    </div>
    {me.identityLocked && !house && <p className="locked-note">易形者已选中你，当前身份可能变化。</p>}
    <div className="tokens" aria-label="我的荣誉标记">
      {me.honor.map(token => <img key={token.id} src={`/art/honor-${token.value}.png`} alt={token.value + " 点"}/>)}
    </div>
  </div>;
}

export function RecordPanel({ session, openChat }: { session: RoomSession; openChat?: boolean }) {
  const { view, send, online } = session;
  const [tab, setTab] = useState(openChat ? "chat" : "events");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [readId, setReadId] = useState(view.chat.at(-1)?.id);
  const panel = useRef<HTMLDivElement>(null);
  const lastChat = view.chat.at(-1)?.id;
  const lastIntel = view.me.intelligence.at(-1)?.id;
  const lastEvent = view.match?.events.at(-1)?.id;
  const lastItem = tab === "chat" ? lastChat : tab === "events" ? lastEvent : lastIntel;
  useEffect(() => {
    if (tab === "chat") setReadId(lastChat);
    if (panel.current) panel.current.scrollTop = panel.current.scrollHeight;
  }, [tab, lastItem]);
  useEffect(() => {
    if (openChat) setTab("chat");
  }, [openChat]);
  async function submit() {
    if (sending || !message.trim()) return;
    setSending(true);
    if (await send({ type: "chat.send", text: message.trim() })) setMessage("");
    setSending(false);
  }
  const tabs = view.match ? [["events", "行动记录"], ["intel", "私密情报"], ["chat", "聊天"]] : [["chat", "聊天"]];
  return <aside className="record-panel" aria-label="桌面记录与聊天">
    <div className="record-header"><h2>{view.match ? "桌面记录" : "房间聊天"}</h2><span>
      {tab === "intel" ? <><i className="lock-icon"/> 仅你可见</> : <><i className="live-dot"/> 公开</>}
    </span></div>
    {view.match && <div className="record-tabs">
      {tabs.map(([id, name]) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
        {name}{id === "chat" && lastChat !== readId && <i className="live-dot"/>}
        {id === "intel" && lastIntel && <span className="chat-count">{view.me.intelligence.length}</span>}
      </button>)}
    </div>}
    <div className="record-pane">
      <div className="record-scroll" ref={panel}>
        {tab === "chat" ? <div className="chat-list">
          {!view.chat.length && <p>向全桌发言，出局后也可以继续讨论。</p>}
          {view.chat.map(item => <div key={item.id}><strong>{item.name} · {clock(item.at)}</strong><p>{item.text}</p></div>)}
        </div> : <ol className="event-list">
          {tab === "intel" && !lastIntel && <li>你还没有查到情报。</li>}
          {(tab === "intel" ? view.me.intelligence : view.match?.events ?? []).map(item =>
            <li key={item.id}><span className="event-time">{clock(item.at)}</span>
              <div><strong>第 {item.round} 夜</strong><p>{item.text}</p></div>
            </li>)}
        </ol>}
      </div>
      {tab === "chat" && <form className="chat-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <input aria-label="聊天消息" placeholder="向全桌发言…" value={message} onChange={e => setMessage(e.target.value)} maxLength={240}/>
        <button className="button secondary small" disabled={!online || sending || !message.trim()}>发送</button>
      </form>}
    </div>
  </aside>;
}

export function playerName(view: GameView, id: string) {
  const seat = view.room.seats.find(seat => seat.id === id);
  return seat ? `${seatNumber(seat.number)} · ${seat.name}` : "";
}
