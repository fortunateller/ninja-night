import { useState } from "react";
import { createRoot } from "react-dom/client";
import { useRoom } from "./session";
import { Entrance, Lobby } from "./entrance";
import { Game } from "./game";
import { Guide } from "./guide";
import "../../../design/preview.css";
import "./game.css";

const code = location.pathname.match(/^\/(?:room|game)\/([a-z0-9]{6})\/?$/i)?.[1].toUpperCase() ?? "";

function App() {
  const session = useRoom(code);
  const { view, error, setError, online, busy, needsJoin, send } = session;
  const [guide, setGuide] = useState(location.pathname.startsWith("/guide"));
  return <>
    <header className="topbar">
      <a className="wordmark" href="/" aria-label="忍者之夜，首页">
        <span className="wordmark-mark"><i/></span>
        <span><strong>忍者之夜</strong><small>NIGHT OF THE NINJA</small></span>
      </a>
      <nav className="main-nav" aria-label="游戏导航">
        <button onClick={() => setGuide(true)}>规则与图鉴</button>
        {view && <button disabled={busy || !online} onClick={() => send({ type: "room.leave" })}>
          {view.match ? "暂离对局" : "离开房间"}
        </button>}
      </nav>
      {view && <span className={`connection ${online ? "online" : ""}`} role="status">
        <i className="live-dot"/>{online ? "已连接" : "正在重连"}
      </span>}
    </header>
    {view && error && <div className="error-banner" role="alert">{error}<button className="text-button" onClick={() => setError("")}>关闭</button></div>}
    <main data-version={view?.room.version} data-window={view?.match?.window} data-prompt={view?.me.prompt?.id}>
      {view ? view.match ? <Game session={{ ...session, view }}/> : <Lobby session={{ ...session, view }}/>
        : code && !needsJoin ? <p className="loading" role="status">正在连接房间 {code}…</p>
        : <Entrance code={code} error={error} openGuide={() => setGuide(true)}/>}
    </main>
    {guide && <Guide close={() => {
      setGuide(false);
      if (location.pathname.startsWith("/guide")) history.replaceState(null, "", "/");
    }}/>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App/>);
