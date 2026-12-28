import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { createGameServer } from "./server";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const launched = process.argv.includes("--windows-launcher");
const server = await createGameServer({
  database: process.env.NINJA_DATA_FILE ?? resolve("data/ninja-night.sqlite"),
  webDir: process.env.NINJA_WEB_DIR ?? resolve("apps/web/dist"),
  trustProxy: process.env.TRUST_PROXY === "1",
});

try {
  await server.app.listen({ port, host });
  const address = server.app.server.address();
  const actualPort = address && typeof address !== "string" ? address.port : port;
  const links = [`http://localhost:${actualPort}`];
  if (host === "0.0.0.0") {
    for (const values of Object.values(networkInterfaces())) {
      for (const entry of values ?? []) if (entry.family === "IPv4" && !entry.internal) links.push(`http://${entry.address}:${actualPort}`);
    }
  }
  if (launched) {
    // The launcher owns the child's input pipe. Closing it also stops orphaned servers.
    process.stdin.once("end", () => { void server.close().catch(console.error); });
    process.stdin.resume();
    console.log(links.join(" "));
  } else {
    console.log(`忍者之夜运行于 ${links[0]}`);
    for (const link of links.slice(1)) console.log(`局域网地址 ${link}`);
  }
} catch (error) {
  console.error(error);
  await server.close();
  process.exitCode = 1;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void server.close().catch(console.error); });
