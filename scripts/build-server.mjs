import { build } from "esbuild";
import { fileURLToPath } from "node:url";

await build({
  entryPoints: [fileURLToPath(new URL("../apps/server/src/main.ts", import.meta.url))],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  alias: {
    "@ninja-night/protocol": fileURLToPath(new URL("../packages/protocol/src/index.ts", import.meta.url)),
    "@ninja-night/rules": fileURLToPath(new URL("../packages/rules/src/index.ts", import.meta.url)),
  },
  outfile: fileURLToPath(new URL("../dist/server.mjs", import.meta.url)),
  sourcemap: true,
});
