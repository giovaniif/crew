import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    // Build this entry separately, after yv starts the isolated daemon.
    outDir: "dist/verify-board",
    rollupOptions: { input: "test/board-preview.html" },
  },
});
