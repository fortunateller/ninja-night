import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { ClientCommand, ClientToServerEvents, GameView, ServerToClientEvents } from "@ninja-night/protocol";

type IntentOf<T> = T extends ClientCommand ? Omit<T, "expectedVersion" | "commandId"> : never;
export type Intent = IntentOf<ClientCommand>;
export type Send = (intent: Intent) => Promise<boolean>;
type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function commandId() {
  // randomUUID is limited to secure contexts, including localhost. LAN HTTP still supports getRandomValues.
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");
}

export async function enter(name: string, code?: string) {
  const path = code ? `/api/rooms/${code}/join` : "/api/rooms";
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "无法进入房间");
  localStorage.setItem("ninja.name", name);
  location.assign(`/room/${result.code}`);
}

export function useRoom(code: string) {
  const [view, setView] = useState<GameView | null>(null);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(false);
  const [needsJoin, setNeedsJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef<GameView | null>(null);
  const connection = useRef<GameSocket | null>(null);
  const pending = useRef(false);
  const clockOffset = useRef(0);

  useEffect(() => {
    if (!code) return;
    const socket: GameSocket = io({ auth: { code, patches: true }, autoConnect: false, reconnectionDelayMax: 4000 });
    connection.current = socket;
    const accept = (next: GameView) => {
      clockOffset.current = next.room.serverTime - Date.now();
      latest.current = next;
      setView(next);
      setOnline(true);
      setNeedsJoin(false);
      localStorage.setItem("ninja.room", next.room.code);
      const path = `/${next.match ? "game" : "room"}/${next.room.code}`;
      if (location.pathname !== path) history.replaceState(null, "", path);
    };
    socket.on("game.snapshot", accept);
    socket.on("game.patch", patch => {
      const current = latest.current;
      if (!current || current.room.version !== patch.baseVersion) {
        socket.emit("command", {
          type: "session.resume", commandId: commandId(), expectedVersion: current?.room.version ?? 0,
        }, () => {});
        return;
      }
      const { baseVersion, ...changes } = patch;
      accept({ ...current, ...changes });
    });
    socket.on("disconnect", () => setOnline(false));
    socket.on("connect_error", error => {
      setOnline(false);
      if (socket.active) return;
      latest.current = null;
      setView(null);
      setNeedsJoin(true);
      if (error.data?.code !== "SESSION_REQUIRED") {
        setError(error.message);
        if (localStorage.getItem("ninja.room") === code) localStorage.removeItem("ninja.room");
      }
    });
    socket.connect();
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      connection.current = null;
    };
  }, [code]);

  const send: Send = async intent => {
    const socket = connection.current;
    const current = latest.current;
    const chat = intent.type === "chat.send";
    if (!socket?.connected || !current || (!chat && pending.current)) return false;
    if (!chat) {
      pending.current = true;
      setBusy(true);
    }
    setError("");
    const command: ClientCommand = { ...intent, commandId: commandId(), expectedVersion: current.room.version };
    try {
      let result;
      try {
        result = await socket.timeout(5000).emitWithAck("command", command);
      } catch {
        // Retry with the original ID so a lost acknowledgement cannot repeat an action.
        if (!socket.connected) throw new Error("offline");
        result = await socket.timeout(5000).emitWithAck("command", command);
      }
      if (!result.ok) {
        setError(result.error ?? "操作未完成，请重试");
        return false;
      }
      if (result.left) {
        if (current.room.status === "lobby") localStorage.removeItem("ninja.room");
        location.replace("/");
      }
      return true;
    } catch {
      setError("暂时无法确认操作，请检查连接后重试。");
      return false;
    } finally {
      if (!chat) {
        pending.current = false;
        setBusy(false);
      }
    }
  };
  return { view, online, needsJoin, busy, error, setError, send, clockOffset };
}

export type RoomSession = ReturnType<typeof useRoom> & { view: GameView };
