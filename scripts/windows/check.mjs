import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { io } from "socket.io-client";

const root = resolve("dist/windows");
const testDir = mkdtempSync(join(root, "test-"));
const exe = join(testDir, "NinjaNight.exe");
copyFileSync(resolve("release/NinjaNight.exe"), exe);
const gameData = join(testDir, "saved", "game.sqlite");
const env = { ...process.env, HOST: "127.0.0.1", PORT: "0", NINJA_DATA_FILE: gameData };
let processHandle;
async function start() {
  processHandle = spawn(exe, ["--headless"], { cwd: testDir, env, windowsHide: true });
  processHandle.stderr.pipe(process.stderr);
  const output = createInterface({ input: processHandle.stdout });
  const [line] = await once(output, "line", { signal: AbortSignal.timeout(40000) });
  const url = line.split(" ")[0];
  assert.match(url, /^http:\/\/localhost:\d+$/);
  env.PORT = new URL(url).port;
  const health = await fetch(url + "/api/health");
  assert.equal((await health.json()).ok, true);
  console.log("Game running", url);
  return url;
}
async function stop() {
  if (!processHandle || processHandle.exitCode !== null) return;
  processHandle.stdin.end();
  const [code] = await once(processHandle, "exit", { signal: AbortSignal.timeout(12000) });
  assert.equal(code, 0);
  processHandle = null;
}

async function connect(url, room, cookie) {
  const socket = io(url, {
    transports: ["websocket"], auth: { code: room }, extraHeaders: { Cookie: cookie },
    reconnection: false, autoConnect: false,
  });
  const snapshot = once(socket, "game.snapshot", { signal: AbortSignal.timeout(5000) });
  socket.connect();
  const [view] = await snapshot;
  return { socket, view };
}
try {
  let url = await start();
  const response = await fetch(url + "/api/rooms", {
    method: "POST", body: JSON.stringify({ name: "房主" }), headers: { "Content-Type": "application/json" },
  });
  assert.equal(response.status, 201);
  const { code } = await response.json();
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const first = await connect(url, code, cookie);
  first.socket.disconnect();
  await stop();
  url = await start();
  const restored = await connect(url, code, cookie);
  assert.equal(restored.view.me.id, first.view.me.id);
  assert.equal(restored.view.room.hostId, first.view.me.id);
  restored.socket.disconnect();
  console.log("SQLite restart and WebSocket session restored");
  const test = spawn(process.execPath, ["--import", "tsx", "scripts/e2e.mjs", "4"], {
    stdio: "inherit", env: { ...process.env, NINJA_E2E_URL: url },
  });
  const [result] = await once(test, "exit");
  assert.equal(result, 0);
} finally {
  await stop();
}
