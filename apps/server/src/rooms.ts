import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { DEFAULT_SETTINGS, MAX_PLAYERS, MIN_PLAYERS, type ChatMessage, type ClientCommand, type CommandResult, type GameView, type RoomSettings, type RoomStatus } from "@ninja-night/protocol";
import { applyTimeouts, assertMatchInvariants, createMatch, privatePlayerView, publicMatchView, publicPlayerFields, RuleError, submitPrompt, type MatchSeat, type MatchState, type RulesContext } from "@ninja-night/rules";
import { RoomStore } from "./store";

export interface RoomSeat extends MatchSeat { sessionHash: string; connected: boolean; offlineSince: number | null; ready: boolean }
export interface RoomState {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: RoomSettings;
  version: number;
  settingsVersion?: number;
  updatedAt: number;
  pausedAt: number | null;
  seats: RoomSeat[];
  match: MatchState | null;
  chat: ChatMessage[];
}

export class RoomError extends Error {
  constructor(message: string, readonly statusCode = 400) { super(message); this.name = "RoomError"; }
}

function requireRoom(condition: unknown, message: string, statusCode = 400): asserts condition {
  if (!condition) throw new RoomError(message, statusCode);
}

export const sessionCookieName = (code: string) => `ninja_session_${code}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const roomAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeToken = () => randomBytes(32).toString("base64url");
const randomValue = () => randomInt(0, 2 ** 32) / 2 ** 32;

export interface RoomManagerOptions { now?: () => number; random?: () => number; offlineGraceMs?: number; idleMs?: number }

export class RoomManager {
  private readonly rooms = new Map<string, RoomState>();
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly offlineGraceMs: number;
  private readonly idleMs: number;
  private readonly chatTimes = new Map<string, number[]>();
  onChange: (code: string) => void = () => {};

  constructor(private readonly store: RoomStore, options: RoomManagerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? randomValue;
    this.offlineGraceMs = options.offlineGraceMs ?? 90_000;
    this.idleMs = options.idleMs ?? 24 * 60 * 60_000;
    for (const room of store.load()) {
      const now = this.now();
      // Connections cannot survive a process restart. Preserve seats and pause an active match.
      let changed = false;
      for (const seat of room.seats) {
        if (seat.connected) { seat.connected = false; seat.offlineSince = now; changed = true; }
        if (room.status === "lobby" && seat.ready) { seat.ready = false; changed = true; }
      }
      if (room.status === "playing" && room.pausedAt === null) { room.pausedAt = now; changed = true; }
      if (changed) { room.version += 1; store.save(room); }
      this.rooms.set(room.code, room);
    }
  }

  private context(room: RoomState, now = this.now()): RulesContext { return { now, random: this.random, settings: room.settings }; }

  private commit(previous: RoomState, room: RoomState, receipt?: { playerId: string; commandId: string; result: CommandResult }): void {
    room.version = previous.version + 1;
    room.updatedAt = this.now();
    room.status = room.match ? room.match.finished ? "finished" : "playing" : "lobby";
    if (room.match) assertMatchInvariants(room.match);
    const lastEvent = previous.match?.id === room.match?.id ? previous.match?.nextEvent ?? 0 : 0;
    const events = room.match?.events.filter((event) => event.id > lastEvent) ?? [];
    this.store.save(room, events, receipt);
    this.rooms.set(room.code, room);
    this.onChange(room.code);
  }

  private code(): string {
    let code: string;
    do code = Array.from({ length: 6 }, () => roomAlphabet[randomInt(roomAlphabet.length)]).join("");
    while (this.rooms.has(code));
    return code;
  }

  private makeSeat(name: string, number: number, token: string): RoomSeat {
    return { id: randomUUID(), number, name, sessionHash: hashToken(token), connected: false, offlineSince: this.now(), ready: false };
  }

  create(name: string, settings: RoomSettings = DEFAULT_SETTINGS): { code: string; token: string; playerId: string } {
    const code = this.code();
    const token = makeToken();
    const seat = this.makeSeat(name, 1, token);
    const room: RoomState = { code, hostId: seat.id, status: "lobby", settings: { ...settings }, version: 1, updatedAt: this.now(), pausedAt: null, seats: [seat], match: null, chat: [] };
    this.store.save(room);
    this.rooms.set(code, room);
    return { code, token, playerId: seat.id };
  }

  join(code: string, name: string, existingToken?: string): { code: string; token: string; playerId: string } {
    const current = this.rooms.get(code);
    requireRoom(current, "房间不存在或已关闭", 404);
    const existing = existingToken && this.authenticate(code, existingToken);
    if (existing) return { code, token: existingToken!, playerId: existing };
    requireRoom(current.status === "lobby", "房间正在游戏，请等待下次开局", 409);
    requireRoom(current.seats.length < MAX_PLAYERS, "房间已满", 409);
    requireRoom(!current.seats.some((seat) => seat.name === name), "该昵称已被使用，请换一个", 409);
    const room = structuredClone(current);
    const number = Array.from({ length: MAX_PLAYERS }, (_, index) => index + 1).find((value) => !room.seats.some((seat) => seat.number === value))!;
    const token = makeToken();
    const seat = this.makeSeat(name, number, token);
    room.seats.push(seat);
    room.seats.sort((a, b) => a.number - b.number);
    this.commit(current, room);
    return { code, token, playerId: seat.id };
  }

  authenticate(code: string, token: string | undefined): string | null {
    if (!token || token.length > 100) return null;
    const hash = hashToken(token);
    return this.rooms.get(code)?.seats.find((seat) => seat.sessionHash === hash)?.id ?? null;
  }

  info(code: string): { status: RoomStatus; count: number } | null {
    const room = this.rooms.get(code);
    return room ? { status: room.status, count: room.seats.length } : null;
  }

  view(code: string, playerId: string): GameView | null {
    const room = this.rooms.get(code);
    if (!room || !room.seats.some((seat) => seat.id === playerId)) return null;
    const seats = room.seats.map((seat) => ({
      id: seat.id, number: seat.number, name: seat.name, connected: seat.connected, ready: seat.ready,
      ...(room.match ? publicPlayerFields(room.match, seat.id) : { alive: true, honorCount: 0, publicHouse: null, revealedCards: [], submitted: false }),
    }));
    return structuredClone({
      room: { code: room.code, hostId: room.hostId, status: room.status, settings: room.settings, version: room.version, serverTime: this.now(), paused: room.pausedAt !== null, seats },
      match: room.match ? publicMatchView(room.match) : null,
      me: room.match ? privatePlayerView(room.match, playerId) : { id: playerId, initialHouse: null, visibleHouse: null, identityLocked: false, honor: [], score: 0, newHonor: [], hand: [], revealedCards: [], draftPacket: [], draftSelected: null, intelligence: [], prompt: null },
      chat: room.chat,
    });
  }

  connected(code: string, playerId: string, connected: boolean): void {
    const current = this.rooms.get(code);
    const original = current?.seats.find((seat) => seat.id === playerId);
    if (!current || !original || original.connected === connected) return;
    const room = structuredClone(current);
    const seat = room.seats.find((player) => player.id === playerId)!;
    const now = this.now();
    seat.connected = connected;
    seat.offlineSince = connected ? null : now;
    if (!connected && room.status === "lobby") seat.ready = false;
    if (connected && room.pausedAt !== null) {
      const duration = Math.max(0, now - room.pausedAt);
      const window = room.match?.round.window;
      if (window && window.deadlineAt !== null) window.deadlineAt += duration;
      for (const other of room.seats) if (!other.connected && other.offlineSince !== null) other.offlineSince = Math.min(now, other.offlineSince + duration);
      room.pausedAt = null;
    } else if (!room.seats.some((player) => player.connected) && room.status === "playing") room.pausedAt = now;
    this.commit(current, room);
  }

  private expire(current: RoomState, now = this.now()): RoomState {
    if (!current.seats.some((seat) => seat.connected)) return current;
    const hasExpiredSeat = current.seats.some(seat => !seat.connected && seat.offlineSince !== null && now - seat.offlineSince >= this.offlineGraceMs);
    const deadline = current.match?.round.window.deadlineAt;
    if (!hasExpiredSeat && (!deadline || deadline > now)) return current;
    const room = structuredClone(current);
    let changed = false;
    const expired = (seat: RoomSeat) => !seat.connected && seat.offlineSince !== null && now - seat.offlineSince >= this.offlineGraceMs;
    const host = room.seats.find((seat) => seat.id === room.hostId);
    if (host && expired(host)) {
      room.hostId = room.seats.find((seat) => seat.connected)!.id;
      changed = true;
    }
    if (room.status === "lobby") {
      const kept = room.seats.filter((seat) => !expired(seat));
      if (kept.length !== room.seats.length) { room.seats = kept; changed = true; }
    }
    if (room.status === "playing" && room.match && room.pausedAt === null) {
      changed = applyTimeouts(room.match, this.context(room, now), (id) => expired(room.seats.find((seat) => seat.id === id)!)) > 0 || changed;
    }
    if (!changed) return current;
    this.commit(current, room);
    return room;
  }

  tick(): void {
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (!room.seats.some((seat) => seat.connected) && now - room.updatedAt >= this.idleMs) {
        this.store.remove(room.code);
        for (const seat of room.seats) this.chatTimes.delete(`${room.code}:${seat.id}`);
        this.rooms.delete(room.code);
        continue;
      }
      this.expire(room, now);
    }
  }

  command(code: string, playerId: string, command: ClientCommand): CommandResult {
    let current = this.rooms.get(code);
    if (!current) return { ok: false, version: 0, error: "房间已关闭" };
    if (!current.seats.some((seat) => seat.id === playerId)) return { ok: false, version: current.version, error: "座位已失效，请重新加入" };
    const previous = this.store.receipt(code, playerId, command.commandId);
    if (previous) return previous;
    current = this.expire(current);
    const room = structuredClone(current);
    const seat = room.seats.find((player) => player.id === playerId);
    let left = false;
    try {
      requireRoom(seat, "座位已失效，请重新加入");
      requireRoom(command.expectedVersion <= current.version, "状态版本无效，请刷新");
      if (["game.start", "room.configure", "game.rematch"].includes(command.type)) {
        requireRoom(command.expectedVersion === current.version, "房间状态已更新，请确认后重试");
      }
      const isHost = room.hostId === playerId;
      switch (command.type) {
        case "session.resume": return { ok: true, version: room.version };
        case "room.ready":
          requireRoom(room.status === "lobby", "准备操作仅在等候室可用");
          requireRoom(command.expectedVersion >= (room.settingsVersion ?? 0), "房间设置已更新，请重新确认准备");
          seat.ready = command.ready;
          break;
        case "room.configure":
          requireRoom(room.status === "lobby" && isHost, "仅等候室房主可以修改设置");
          if (room.settings.timerEnabled !== command.settings.timerEnabled || room.settings.actionSeconds !== command.settings.actionSeconds) {
            room.settings = { ...command.settings };
            room.settingsVersion = current.version + 1;
            room.seats.forEach((player) => { player.ready = false; });
          }
          break;
        case "room.leave":
          left = true;
          if (room.status === "lobby") {
            room.seats = room.seats.filter((player) => player.id !== playerId);
            if (!room.seats.length) {
              this.store.remove(code);
              this.chatTimes.delete(`${code}:${playerId}`);
              this.rooms.delete(code);
              return { ok: true, version: current.version + 1, left: true };
            }
            if (isHost) room.hostId = (room.seats.find((player) => player.connected) ?? room.seats[0]).id;
          }
          break;
        case "game.start":
          requireRoom(room.status === "lobby" && isHost, "仅房主可以开局");
          requireRoom(room.seats.length >= MIN_PLAYERS && room.seats.length <= MAX_PLAYERS, "游戏需要 4–11 位玩家");
          requireRoom(room.seats.every((player) => player.ready && player.connected), "所有玩家都在线并准备后才能开局");
          room.seats.sort((a, b) => a.number - b.number).forEach((player, index) => { player.number = index + 1; });
          room.match = createMatch(randomUUID(), room.seats.map(({ id, number, name }) => ({ id, number, name })), this.context(room));
          room.pausedAt = null;
          break;
        case "game.rematch":
          requireRoom(room.status === "finished" && isHost, "本局结束后由房主返回等候室");
          room.match = null; room.pausedAt = null;
          room.settingsVersion = current.version + 1;
          room.seats.forEach((player) => { player.ready = false; });
          break;
        case "chat.send": {
          const now = this.now();
          const key = `${code}:${playerId}`;
          const recent = (this.chatTimes.get(key) ?? []).filter((time) => now - time < 5000);
          requireRoom(recent.length < 6, "发言过快，请稍后再试");
          this.chatTimes.set(key, [...recent, now]);
          room.chat.push({ id: randomUUID(), playerId, name: seat.name, text: command.text, at: now });
          if (room.chat.length > 150) room.chat.splice(0, room.chat.length - 150);
          break;
        }
        default:
          requireRoom(room.status === "playing" && room.match, "当前没有可操作的对局");
          // Prompt IDs are step-specific leases. Concurrent submissions in the same window remain valid even when a peer increments the global version.
          submitPrompt(room.match, playerId, command, this.context(room));
          break;
      }
      const result: CommandResult = { ok: true, version: current.version + 1, ...(left ? { left: true } : {}) };
      this.commit(current, room, { playerId, commandId: command.commandId, result });
      return result;
    } catch (error) {
      if (error instanceof RoomError || error instanceof RuleError) return { ok: false, version: current.version, error: error.message };
      throw error;
    }
  }
}
