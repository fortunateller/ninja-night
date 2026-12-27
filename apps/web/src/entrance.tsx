import { useState, type FormEvent } from "react";
import { MAX_PLAYERS, MIN_PLAYERS, roomCodeSchema } from "@ninja-night/protocol";
import { Avatar, RecordPanel, seatNumber } from "./components";
import { enter, type RoomSession } from "./session";

export function Entrance({ code, error, openGuide }: { code: string; error: string; openGuide: () => void }) {
  const [name, setName] = useState(localStorage.getItem("ninja.name") ?? "");
  const [room, setRoom] = useState(code);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const recent = localStorage.getItem("ninja.room");
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const creating = (event.nativeEvent as SubmitEvent).submitter?.id === "create";
    if (!name.trim()) return setProblem("请输入昵称。");
    const parsed = roomCodeSchema.safeParse(room);
    if (!creating && !parsed.success) return setProblem("请输入 6 位字母或数字组成的房间码。");
    setProblem("");
    setBusy(true);
    try {
      await enter(name.trim(), creating ? undefined : parsed.data);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "暂时无法进入房间。");
      setBusy(false);
    }
  }
  return <section className="home-page">
    <div className="hero">
      <div className="hero-content">
        <h1>忍者之夜</h1>
        <p className="hero-english">NIGHT OF THE NINJA</p>
        <div className="hero-rule"/>
        <p className="hero-line">月色之下，谁是同袍？</p>
        <p className="hero-description">暗藏身份，轮选忍术，探查对手。<br/>让你的阵营熬过这一夜。</p>
        <div className="hero-facts"><span>4–11 人</span><span>秘密身份</span><span>实时桌游</span></div>
        <form className="join-box join-form" onSubmit={join}>
          <label htmlFor="name">昵称</label>
          <input id="name" placeholder="输入你的昵称" maxLength={16} autoComplete="nickname" value={name} onChange={e => setName(e.target.value)}/>
          {!code && <button id="create" className="button primary large" disabled={busy}>创建房间 <span className="arrow"/></button>}
          <label htmlFor="room-code">房间码</label>
          <div>
            <input id="room-code" maxLength={6} placeholder="输入 6 位房间码" autoComplete="off" spellCheck={false} value={room} onChange={e => setRoom(e.target.value.toUpperCase())}/>
            <button className={`button ${code ? "primary" : "secondary"}`} disabled={busy}>加入</button>
          </div>
          <p className="form-feedback" role="alert">{problem || error}</p>
        </form>
        <div className="home-links">
          <button className="text-button" onClick={openGuide}>规则与卡牌图鉴 <span className="arrow"/></button>
          {recent && recent !== code && <a href={`/room/${recent}`}>返回房间 {recent}</a>}
        </div>
      </div>
    </div>
  </section>;
}

export function Lobby({ session }: { session: RoomSession }) {
  const { view, send, online, busy } = session;
  const { code, seats, settings, hostId } = view.room;
  const me = seats.find(seat => seat.id === view.me.id)!;
  const isHost = hostId === me.id;
  const ready = seats.filter(seat => seat.connected && seat.ready).length;
  const enough = seats.length >= MIN_PLAYERS;
  const canStart = enough && ready === seats.length;
  const [copied, setCopied] = useState("");
  const invite = `${location.origin}/room/${code}`;
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("已复制到剪贴板");
    } catch {
      setCopied(text);
    }
  }
  const configure = (change: Partial<typeof settings>) => send({ type: "room.configure", settings: { ...settings, ...change } });
  return <section className="lobby-page">
    <div className="lobby-heading">
      <div>
        <h1>月下集结</h1>
        <p>{!enough ? `还需 ${MIN_PLAYERS - seats.length} 位玩家才能开局。` : canStart ? "全员就绪，等待房主开启第一夜。" : "所有人准备后，由房主开启第一夜。"}</p>
      </div>
      <div className="room-invite">
        <span>房间码</span>
        <strong className="room-code">{code}</strong>
        <div className="copy-actions">
          <button className="button secondary small" onClick={() => copy(code)}>复制房间码</button>
          <button className="button secondary small" onClick={() => copy(invite)}>复制邀请链接</button>
        </div>
        <small aria-live="polite">{copied}</small>
      </div>
    </div>
    <div className="lobby-grid">
      <section className="lobby-seats">
        <div className="section-heading"><h2>座位</h2><span>{seats.length} / {MAX_PLAYERS} 人</span></div>
        <ul className="lobby-list">
          {seats.map(seat => <li key={seat.id} className={seat.id === me.id ? "self-row" : ""}>
            <Avatar seat={seat}/>
            <div><strong>{seat.name}</strong><small>{seatNumber(seat.number)} 号座{seat.id === hostId && " · 房主"}{seat.id === me.id && " · 你"}</small></div>
            <span className={seat.ready && seat.connected ? "ready" : "not-ready"}>
              {seat.connected ? (seat.ready ? "已准备" : "未准备") : "离线"}
            </span>
          </li>)}
        </ul>
        <div className="empty-seats">
          {Array.from({ length: MAX_PLAYERS }, (_, i) => i + 1).filter(n => !seats.some(s => s.number === n))
            .map(n => <span className="empty-seat" key={n}>{seatNumber(n)}</span>)}
          {seats.length < MAX_PLAYERS && <span>可继续邀请 {MAX_PLAYERS - seats.length} 人</span>}
        </div>
      </section>
      <aside className="room-setting">
        <h2>本局设置</h2>
        <dl>
          <div><dt>模式</dt><dd>经典多人</dd></div>
          <div><dt>阵营配置</dt><dd>{enough ? `${Math.floor(seats.length / 2)} 莲族 · ${Math.floor(seats.length / 2)} 鹤族${seats.length % 2 ? " · 1 浪人" : ""}` : "等待更多玩家"}</dd></div>
          <div><dt>目标荣誉</dt><dd>10 点</dd></div>
          <div><dt>行动限时</dt><dd>{isHost ?
            <select aria-label="行动限时" disabled={!online || busy} value={settings.timerEnabled ? settings.actionSeconds : 0}
              onChange={event => {
                const value = Number(event.target.value);
                void configure({ timerEnabled: value !== 0, actionSeconds: value || settings.actionSeconds });
              }}>
              <option value="0">不限时</option>
              {[15, 30, 45, 60, 90, 120].map(seconds => <option value={seconds} key={seconds}>{seconds} 秒</option>)}
            </select> : settings.timerEnabled ? settings.actionSeconds + " 秒" : "不限时"}</dd></div>
        </dl>
        {isHost && <p className="setting-note">修改限时后，所有玩家需重新准备。</p>}
        <div className="ready-note"><strong>{ready} / {seats.length}</strong> 位玩家已准备</div>
        <button className={`button full ${me.ready ? "secondary" : "primary"}`} disabled={!online || busy}
          onClick={() => send({ type: "room.ready", ready: !me.ready })}>{me.ready ? "取消准备" : "准备"}</button>
        {isHost && <button className="button primary full" disabled={!online || busy || !canStart} onClick={() => send({ type: "game.start" })}>开始游戏 <span className="arrow"/></button>}
      </aside>
      <RecordPanel session={session} openChat/>
    </div>
  </section>;
}
