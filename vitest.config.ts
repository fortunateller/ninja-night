import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@ninja-night/protocol": fileURLToPath(new URL("./packages/protocol/src/index.ts", import.meta.url)),
      "@ninja-night/rules": fileURLToPath(new URL("./packages/rules/src/index.ts", import.meta.url)),
    },
  },
  test: { include: ["packages/**/*.test.ts", "apps/**/*.test.ts"], testTimeout: 15000 },
});
