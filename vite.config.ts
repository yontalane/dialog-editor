import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [svelte()],
  // Keep Rust's compile errors on screen, and use the port tauri.conf.json expects.
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**", "**/corpus/generator/**"] } },
  // The oldest web views the app runs in: Safari on macOS 14.5, and WebView2.
  build: { target: ["safari17.5", "chrome123"] },
  test: { include: ["src/**/*.test.ts"] },
});
