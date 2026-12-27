import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { createGameServer } from "./server";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const server = await createGameServer({
  database: process.env.NINJA_DATA_FILE ?? resolve("data/ninja-night.sqlite"),
  webDir: process.env.NINJA_WEB_DIR ?? resolve("apps/web/dist"),
  trustProxy: process.env.TRUST_PROXY === "1",
});

try {
  await server.app.listen({ port, host });
  console.log(`忍者之夜运行于 http://localhost:${port}`);
  if (host === "0.0.0.0") {
    for (const values of Object.values(networkInterfaces())) {
      for (const entry of values ?? []) if (entry.family === "IPv4" && !entry.internal) console.log(`局域网地址 http://${entry.address}:${port}`);
    }
  }
} catch (error) {
  console.error(error);
  await server.close();
  process.exitCode = 1;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void server.close().catch(console.error); });
