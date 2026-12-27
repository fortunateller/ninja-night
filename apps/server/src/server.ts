import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { Server, type Socket } from "socket.io";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { IncomingHttpHeaders } from "node:http";
import {
  commandSchema, createRoomSchema, joinRoomSchema, roomCodeSchema,
  type ClientToServerEvents, type ServerToClientEvents, type GameView, type GamePatch,
} from "@ninja-night/protocol";
import { RoomManager, RoomError, sessionCookieName, type RoomManagerOptions } from "./rooms";
import { RoomStore } from "./store";

interface SocketData { code: string; playerId: string; lastView?: GameView }
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
export interface ServerOptions { database?: string; webDir?: string | false; rooms?: RoomManagerOptions; tickMs?: number; trustProxy?: boolean }

function cookieToken(header: string | undefined, code: string): string | undefined {
  const prefix = `${sessionCookieName(code)}=`;
  return header?.split(";").map((item) => item.trim()).find((item) => item.startsWith(prefix))?.slice(prefix.length);
}

function cookie(code: string, token: string, secure: boolean): string {
  return `${sessionCookieName(code)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure ? "; Secure" : ""}`;
}

function sameOrigin(headers: IncomingHttpHeaders, trustProxy: boolean): boolean {
  if (!headers.origin) return true;
  const forwarded = trustProxy ? headers["x-forwarded-host"] : undefined;
  const host = (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : headers.host)?.toLowerCase();
  try { return new URL(headers.origin).host.toLowerCase() === host; } catch { return false; }
}

export async function createGameServer(options: ServerOptions = {}) {
  const trustProxy = options.trustProxy ?? false;
  const app = Fastify({ logger: false, bodyLimit: 16_384, trustProxy });
  const store = new RoomStore(options.database ?? resolve("data/ninja-night.sqlite"));
  const rooms = new RoomManager(store, options.rooms);
  const io = new Server<ClientToServerEvents, ServerToClientEvents, {}, SocketData>(app.server, {
    serveClient: false, maxHttpBufferSize: 16_384, pingInterval: 20_000, pingTimeout: 10_000,
    allowRequest: (request, callback) => callback(null, sameOrigin(request.headers, trustProxy)),
  });
  const connections = new Map<string, Set<string>>();
  const keyOf = (code: string, id: string) => `${code}:${id}`;

  function sendView(socket: GameSocket, forceSnapshot = false) {
    const view = rooms.view(socket.data.code, socket.data.playerId);
    if (!view) return;
    const previous = socket.data.lastView;
    if (!previous || forceSnapshot || socket.handshake.auth.patches !== true) {
      socket.emit("game.snapshot", view);
    } else if (previous.room.version !== view.room.version) {
      const patch: GamePatch = { baseVersion: previous.room.version, room: view.room };
      // Compare only views already filtered for this socket, including private prompt changes.
      for (const field of ["match", "me", "chat"] as const) {
        if (JSON.stringify(previous[field]) !== JSON.stringify(view[field])) {
          Object.assign(patch, { [field]: view[field] });
        }
      }
      socket.emit("game.patch", patch);
    }
    socket.data.lastView = view;
  }
  rooms.onChange = (code) => {
    for (const socket of io.sockets.sockets.values()) if (socket.data.code === code) sendView(socket);
  };

  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "same-origin");
    reply.header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
    if (request.method === "POST" && !sameOrigin(request.headers, trustProxy)) return reply.code(403).send({ error: "请求来源不受信任" });
  });

  app.get("/api/health", async () => ({ ok: true, version: "1.0.0" }));
  app.post("/api/rooms", async (request, reply) => {
    const parsed = createRoomSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    const result = rooms.create(parsed.data.name, parsed.data.settings);
    return reply.code(201).header("Set-Cookie", cookie(result.code, result.token, request.protocol === "https")).send({ code: result.code });
  });
  app.get<{ Params: { code: string } }>("/api/rooms/:code/session", async (request, reply) => {
    const code = roomCodeSchema.safeParse(request.params.code);
    if (!code.success) return reply.code(400).send({ error: "房间码应为 6 位字母或数字" });
    const info = rooms.info(code.data);
    if (!info) return reply.code(404).send({ error: "房间不存在或已关闭" });
    return { ...info, joined: Boolean(rooms.authenticate(code.data, cookieToken(request.headers.cookie, code.data))) };
  });
  app.post<{ Params: { code: string } }>("/api/rooms/:code/join", async (request, reply) => {
    const code = roomCodeSchema.safeParse(request.params.code);
    const parsed = joinRoomSchema.safeParse(request.body);
    if (!code.success) return reply.code(400).send({ error: "房间码应为 6 位字母或数字" });
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    const result = rooms.join(code.data, parsed.data.name, cookieToken(request.headers.cookie, code.data));
    return reply.header("Set-Cookie", cookie(result.code, result.token, request.protocol === "https")).send({ code: result.code });
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof RoomError) return reply.code(error.statusCode).send({ error: error.message });
    if (error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number" && error.statusCode < 500) return reply.code(error.statusCode).send({ error: "请求格式或大小不合法" });
    console.error("HTTP request failed:", error);
    return reply.code(500).send({ error: "服务器暂时无法处理请求" });
  });

  io.use((socket, next) => {
    const code = roomCodeSchema.safeParse(socket.handshake.auth?.code);
    if (!code.success || !rooms.info(code.data)) {
      const error = new Error("房间不存在或已关闭") as Error & { data?: unknown };
      error.data = { code: "ROOM_NOT_FOUND" }; next(error); return;
    }
    const playerId = rooms.authenticate(code.data, cookieToken(socket.handshake.headers.cookie, code.data));
    if (!playerId) {
      const error = new Error("请先加入房间") as Error & { data?: unknown };
      error.data = { code: "SESSION_REQUIRED" }; next(error); return;
    }
    socket.data = { code: code.data, playerId };
    next();
  });

  io.on("connection", (socket) => {
    const { code, playerId } = socket.data;
    const key = keyOf(code, playerId);
    const sockets = connections.get(key) ?? new Set<string>();
    sockets.add(socket.id); connections.set(key, sockets);
    void socket.join(code);
    if (sockets.size === 1) rooms.connected(code, playerId, true);
    if (!socket.data.lastView) sendView(socket);
    socket.on("command", (raw, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      const parsed = commandSchema.safeParse(raw);
      if (!parsed.success) { acknowledge({ ok: false, version: rooms.view(code, playerId)?.room.version ?? 0, error: "操作参数不合法" }); return; }
      try {
        const result = rooms.command(code, playerId, parsed.data);
        acknowledge(result);
        if (result.left) {
          setTimeout(() => {
            for (const item of io.sockets.sockets.values()) if (item.data.code === code && item.data.playerId === playerId) item.disconnect(true);
          }, 30);
        } else if (!result.ok || parsed.data.type === "session.resume") sendView(socket, true);
      } catch (error) {
        console.error("Room command failed:", error);
        acknowledge({ ok: false, version: rooms.view(code, playerId)?.room.version ?? 0, error: "本次操作未完成，请重试" });
      }
    });
    socket.on("disconnect", () => {
      const active = connections.get(key);
      active?.delete(socket.id);
      if (!active?.size) { connections.delete(key); rooms.connected(code, playerId, false); }
    });
  });

  const webDir = options.webDir === false ? false : options.webDir ?? resolve("apps/web/dist");
  if (webDir && existsSync(resolve(webDir, "index.html"))) {
    await app.register(fastifyStatic, { root: resolve(webDir), prefix: "/", maxAge: 0 });
    app.setNotFoundHandler((request, reply) => {
      const pathname = request.url.split("?")[0];
      if (request.method === "GET" && (/^\/(room|game)\/[a-zA-Z0-9]{6}\/?$/.test(pathname) || /^\/guide\/?$/.test(pathname))) return reply.sendFile("index.html");
      return reply.code(404).send({ error: "页面不存在" });
    });
  } else app.get("/", async () => ({ service: "ninja-night", web: "运行 npm run build 或 npm run dev 打开 Web 客户端" }));

  const ticker = setInterval(() => { try { rooms.tick(); } catch (error) { console.error("Room timer failed:", error); } }, options.tickMs ?? 500);
  ticker.unref();
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    clearInterval(ticker);
    io.disconnectSockets(true);
    await new Promise<void>((resolveClose) => io.close(() => resolveClose()));
    await app.close();
    store.close();
  }
  return { app, io, rooms, close };
}
