import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, unlinkSync, rmdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io, type Socket } from "socket.io-client";
import type { ClientCommand, ClientToServerEvents, CommandResult, GameView, ServerToClientEvents } from "@ninja-night/protocol";
import { createGameServer } from "./server";
import { RoomManager } from "./rooms";
import { RoomStore } from "./store";

const running: Array<Awaited<ReturnType<typeof createGameServer>>> = [];
const clients: TestClient[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) client.socket.disconnect();
  for (const server of running.splice(0)) await server.close();
});

type ClientIntent = ClientCommand extends infer Command ? Command extends ClientCommand ? Omit<Command, "commandId" | "expectedVersion"> : never : never;
interface TestClient { socket: Socket<ServerToClientEvents, ClientToServerEvents>; view: GameView; cookie: string }

async function waitFor(check: () => boolean, message = "state did not arrive") {
  for (let index = 0; index < 300; index += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(message);
}

async function openServer() {
  const server = await createGameServer({ database: ":memory:", webDir: false });
  running.push(server);
  const url = await server.app.listen({ host: "127.0.0.1", port: 0 });
  return { server, url };
}

async function entry(url: string, name: string, code?: string) {
  const response = await fetch(`${url}/api/rooms${code ? `/${code}/join` : ""}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
  expect(response.ok).toBe(true);
  const result = await response.json() as { code: string; token?: string };
  const cookie = response.headers.get("set-cookie")!;
  expect(cookie).toContain("HttpOnly");
  expect(result.token).toBeUndefined();
  return { code: result.code, cookie: cookie.split(";")[0] };
}

async function connect(url: string, code: string, cookie: string): Promise<TestClient> {
  const socket: TestClient["socket"] = io(url, { auth: { code }, transports: ["websocket"], extraHeaders: { Cookie: cookie }, reconnection: false, autoConnect: false });
  const client = { socket, cookie, view: null as unknown as GameView };
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    socket.on("game.snapshot", (view) => { client.view = view; resolve(); });
    socket.once("connect_error", reject);
    socket.connect();
  });
  return client;
}

function send(client: TestClient, intent: ClientIntent, commandId = randomUUID(), expectedVersion = client.view.room.version): Promise<CommandResult> {
  const command = { ...intent, commandId, expectedVersion } as ClientCommand;
  return new Promise((resolve, reject) => {
    client.socket.timeout(3000).emit("command", command, (error, result) => error ? reject(error) : resolve(result));
  });
}

async function sendPrompt(client: TestClient, options: string[]) {
  const prompt = client.view.me.prompt!;
  return send(client, { type: prompt.command, promptId: prompt.id, optionIds: options });
}

describe("real HTTP and Socket.IO rooms", () => {
  it("supports concurrent drafts, private views, reconnect, idempotency, a full game and rematch", async () => {
    const { url } = await openServer();
    const host = await entry(url, "房主");
    const team = [await connect(url, host.code, host.cookie)];
    for (let index = 2; index <= 4; index += 1) {
      const guest = await entry(url, `玩家${index}`, host.code);
      team.push(await connect(url, host.code, guest.cookie));
    }
    await waitFor(() => team.every((client) => client.view.room.seats.length === 4 && client.view.room.seats.every((seat) => seat.connected)));
    expect((await Promise.all(team.map((client) => send(client, { type: "room.ready", ready: true })))).every((result) => result.ok)).toBe(true);
    await waitFor(() => team[0].view.room.seats.every((seat) => seat.ready));
    expect((await send(team[0], { type: "game.start" })).ok).toBe(true);
    await waitFor(() => team.every((client) => client.view.match?.draftStep === 1));
    const actual = team.map((client) => client.view.me.draftPacket.slice());
    expect(new Set(actual.flat()).size).toBe(12);
    expect(JSON.stringify(team[0].view)).not.toContain("sessionHash");
    expect(team[0].view.room.seats[1]).not.toHaveProperty("hand");
    expect((await sendPrompt(team[1], [actual[0][0]])).ok).toBe(false);
    const first = team[0].view.me.prompt!;
    const commandId = randomUUID(); const version = team[0].view.room.version;
    const original = await send(team[0], { type: first.command, promptId: first.id, optionIds: [actual[0][0]] }, commandId, version);
    expect(original.ok).toBe(true);
    const previousId = team[1].view.me.id;
    team[1].socket.disconnect();
    team[1] = await connect(url, host.code, team[1].cookie);
    expect(team[1].view.me.id).toBe(previousId);
    expect(team[1].view.me.draftPacket).toEqual(actual[1]);
    expect((await Promise.all(team.slice(1).map((client, index) => sendPrompt(client, [actual[index + 1][0]])))).every((result) => result.ok)).toBe(true);
    await waitFor(() => team.every((client) => client.view.match?.draftStep === 2));
    expect(team[1].view.me.draftPacket).toEqual(actual[0].slice(1));
    expect(await send(team[0], { type: first.command, promptId: first.id, optionIds: [actual[0][0]] }, commandId, version)).toEqual(original);
    const unauthorizedJoin = await fetch(`${url}/api/rooms/${host.code}/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "陌生人" }) });
    expect(unauthorizedJoin.status).toBe(409);
    expect((await send(team[2], { type: "chat.send", text: "身份仍然保密" })).ok).toBe(true);
    await waitFor(() => team.every((client) => client.view.chat.at(-1)?.text === "身份仍然保密"));
    for (let stage = 0; stage < 100; stage += 1) {
      await waitFor(() => team.some((client) => client.view.me.prompt) || team[0].view.room.status === "finished");
      if (team[0].view.room.status === "finished") break;
      const pending = team.filter((client) => client.view.me.prompt);
      const oldPrompt = pending[0].view.me.prompt!.id;
      const results = await Promise.all(pending.map((client) => {
        const prompt = client.view.me.prompt!;
        return sendPrompt(client, prompt.kind === "draft" ? [prompt.options[0].id] : []);
      }));
      expect(results.every((result) => result.ok)).toBe(true);
      await waitFor(() => team.every((client) => client.view.me.prompt?.id !== oldPrompt));
    }
    expect(team[0].view.room.status).toBe("finished");
    await waitFor(() => team.every((client) => client.view.room.status === "finished"));
    expect(team[0].view.match?.summary?.winners.length).toBeGreaterThan(0);
    expect((await send(team[0], { type: "game.rematch" })).ok).toBe(true);
    await waitFor(() => team.every((client) => client.view.room.status === "lobby"));
    expect(team[0].view.match).toBeNull();
    expect(team[0].view.room.seats.every((seat) => !seat.ready)).toBe(true);
  });
});

function managerCommand(manager: RoomManager, code: string, playerId: string, intent: ClientIntent, commandId = randomUUID()) {
  const view = manager.view(code, playerId)!;
  return manager.command(code, playerId, { ...intent, expectedVersion: view.room.version, commandId } as ClientCommand);
}

function managerRoom(manager: RoomManager, timerEnabled = true) {
  const host = manager.create("房主", { timerEnabled, actionSeconds: 45 });
  const guests = [host, ...[2, 3, 4].map((index) => manager.join(host.code, `玩家${index}`))];
  for (const guest of guests) { manager.connected(host.code, guest.playerId, true); managerCommand(manager, host.code, guest.playerId, { type: "room.ready", ready: true }); }
  expect(managerCommand(manager, host.code, host.playerId, { type: "game.start" }).ok).toBe(true);
  return { host, guests };
}

describe("durable and offline room state", () => {
  it("rejects a stale ready after settings change while allowing concurrent ready operations", () => {
    const store = new RoomStore(":memory:");
    try {
      const manager = new RoomManager(store);
      const host = manager.create("房主");
      const guest = manager.join(host.code, "玩家2");
      const version = manager.view(host.code, guest.playerId)!.room.version;
      const ready = { type: "room.ready", ready: true, expectedVersion: version, commandId: randomUUID() } as const;
      expect(managerCommand(manager, host.code, host.playerId, {
        type: "room.configure", settings: { timerEnabled: false, actionSeconds: 45 },
      }).ok).toBe(true);
      expect(manager.command(host.code, guest.playerId, ready).ok).toBe(false);
      const next = manager.view(host.code, guest.playerId)!.room.version;
      expect(manager.command(host.code, host.playerId, { ...ready, expectedVersion: next }).ok).toBe(true);
      expect(manager.command(host.code, guest.playerId, { ...ready, expectedVersion: next }).ok).toBe(true);
    } finally { store.close(); }
  });
  it("restores a private seat, submitted choice and remaining deadline after a database restart", () => {
    const directory = mkdtempSync(join(tmpdir(), "ninja-night-db-"));
    const filename = join(directory, "test.sqlite");
    let now = 1000;
    let store = new RoomStore(filename);
    try {
      let manager = new RoomManager(store, { now: () => now, random: () => 0.3 });
      const { host, guests } = managerRoom(manager);
      const before = manager.view(host.code, host.playerId)!;
      const prompt = before.me.prompt!;
      const commandId = randomUUID();
      const intent = { type: prompt.command, promptId: prompt.id, optionIds: [prompt.options[0].id] } as ClientIntent;
      const result = managerCommand(manager, host.code, host.playerId, intent, commandId);
      expect(result.ok).toBe(true);
      store.close(); now += 1000;
      store = new RoomStore(filename);
      manager = new RoomManager(store, { now: () => now, random: () => 0.3 });
      expect(manager.authenticate(host.code, host.token)).toBe(host.playerId);
      expect(manager.view(host.code, host.playerId)?.room.paused).toBe(true);
      const deadline = manager.view(host.code, guests[1].playerId)!.match!.deadlineAt!;
      now += 10_000;
      manager.connected(host.code, host.playerId, true);
      const after = manager.view(host.code, host.playerId)!;
      expect(after.me.draftSelected).toBe(prompt.options[0].id);
      expect(after.me.visibleHouse).toEqual(before.me.visibleHouse);
      expect(after.match?.deadlineAt).toBe(deadline + 10_000);
      expect(managerCommand(manager, host.code, host.playerId, intent, commandId)).toEqual(result);
    } finally {
      store.close();
      for (const file of [filename, filename + "-wal", filename + "-shm"]) if (existsSync(file)) unlinkSync(file);
      rmdirSync(directory);
    }
  });
  it("applies offline defaults with the action clock off and pauses while everybody is disconnected", () => {
    let now = 1000;
    const store = new RoomStore(":memory:");
    try {
      const manager = new RoomManager(store, { now: () => now, offlineGraceMs: 1000 });
      const { host, guests } = managerRoom(manager, false);
      manager.connected(host.code, guests[1].playerId, false);
      now += 1001; manager.tick();
      const view = manager.view(host.code, guests[1].playerId)!;
      expect(view.me.draftSelected).not.toBeNull(); expect(view.match?.deadlineAt).toBeNull();
      for (const guest of guests) manager.connected(host.code, guest.playerId, false);
      const paused = manager.view(host.code, host.playerId)!;
      now += 30_000; manager.tick();
      expect(manager.view(host.code, host.playerId)?.room.version).toBe(paused.room.version);
      manager.connected(host.code, host.playerId, true);
      expect(manager.view(host.code, host.playerId)?.room.paused).toBe(false);
      expect(manager.view(host.code, host.playerId)?.match?.draftStep).toBe(1);
    } finally { store.close(); }
  });
});
