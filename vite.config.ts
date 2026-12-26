import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { roomsPlugin } from "./scripts/rooms-plugin";
import { studioPlugin } from "./scripts/studio-plugin";

// This branch tries out Jolt behind Rapier's functions; PHYSICS=rapier gives the old engine, to compare.
const jolt = fileURLToPath(new URL("./src/physics/jolt/index.ts", import.meta.url));

export default defineConfig({
  base: "./",
  resolve: { alias: process.env.PHYSICS === "rapier" ? {} : { "@dimforge/rapier3d-compat": jolt } },
  plugins: [studioPlugin(), roomsPlugin()],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 2100,
    rollupOptions: {
      input: {
        main: 'index.html',
        studio: 'studio/index.html',
      },
      output: {
        manualChunks(id) {
          if (id.includes("three")) {
            return "three";
          }
          if (id.includes("@dimforge/rapier3d-compat")) {
            return "rapier";
          }
          if (id.includes("jolt-physics")) {
            return "jolt";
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
});