import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const backend = `http://127.0.0.1:${process.env.PORT ?? 3000}`;
export default defineConfig({
  root,
  plugins: [react()],
  publicDir: fileURLToPath(new URL("../../assets", import.meta.url)),
  resolve: {
    alias: { "@ninja-night/protocol": fileURLToPath(new URL("../../packages/protocol/src/index.ts", import.meta.url)) },
  },
  server: {
    fs: {
      allow: [root, resolve(root, "../../design"), resolve(root, "../../packages/protocol"),
        resolve(root, "../../assets"), resolve(root, "../../node_modules")],
    },
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": { target: backend },
      "/socket.io": { target: backend, ws: true },
    },
  },
});
