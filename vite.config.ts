import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { NOXUS_ICONS } from "./build-noxus-icons";

// Emit square PNG app icons (dark background, safe padding) at the site root.
// The wide transparent logo must never be used as the home-screen icon: iOS
// crops it to a square and paints transparency white.
function noxusIconsPlugin(): Plugin {
  return {
    name: "noxus-app-icons",
    generateBundle() {
      for (const [fileName, base64] of Object.entries(NOXUS_ICONS)) {
        this.emitFile({
          type: "asset",
          fileName,
          source: Buffer.from(base64, "base64"),
        });
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  root: path.resolve(__dirname),
  server: {
    host: "::",
    port: 8080,
    fs: {
      strict: false,
    },
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), noxusIconsPlugin(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
