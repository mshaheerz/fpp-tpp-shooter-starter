import { defineConfig } from "vite";
import { gameSitesPlugin } from "./scripts/game-sites-plugin";
import { roomsPlugin } from "./scripts/rooms-plugin";
import { studioPlugin } from "./scripts/studio-plugin";

export default defineConfig(({ mode }) => {
  // For sites such as itch.io: without the Map Studio and online play.
  const isForGameSites = mode === "game-sites";
  return {
  base: "./",
  plugins: [studioPlugin(), roomsPlugin(), isForGameSites && gameSitesPlugin()],
  build: {
    outDir: isForGameSites ? "dist-game-sites" : "dist",
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 2100,
    rollupOptions: {
      input: {
        main: 'index.html',
        ...(isForGameSites ? {} : { studio: 'studio/index.html' }),
      },
      output: {
        manualChunks(id) {
          if (id.includes("three")) {
            return "three";
          }
          if (id.includes("@dimforge/rapier3d-compat")) {
            return "rapier";
          }
        },
        codeSplitting: true
      }
    }
  },
  server: {
    port: 5173,
    open: true
  }
  };
});