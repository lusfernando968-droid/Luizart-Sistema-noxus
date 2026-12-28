import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { componentTagger } from "lovable-tagger";
import { NOXUS_ICONS } from "./build-noxus-icons";
import { NOXUS_OG_IMAGES } from "./build-noxus-og";

// Emit square PNG app icons (dark background, safe padding) at the site root.
// The wide transparent logo must never be used as the home-screen icon: iOS
// crops it to a square and paints transparency white.
function noxusIconsPlugin(): Plugin {
  return {
    name: "noxus-app-icons",
    generateBundle() {
      for (const [fileName, base64] of Object.entries({ ...NOXUS_ICONS, ...NOXUS_OG_IMAGES })) {
        this.emitFile({
          type: "asset",
          fileName,
          source: Buffer.from(base64, "base64"),
        });
      }
    },
  };
}

// WhatsApp/social crawlers do not run the SPA. Emit a copy of index.html
// with anamnesis-specific Open Graph tags; Vercel rewrites /anamnese/* to it
// while React Router still reads the original token from the browser URL.
function anamnesisPreviewPlugin(): Plugin {
  return {
    name: "noxus-anamnesis-preview",
    closeBundle() {
      const indexPath = path.resolve(__dirname, "dist/index.html");
      if (!fs.existsSync(indexPath)) return;
      const html = fs.readFileSync(indexPath, "utf8")
        .replace("<title>Noxus Gestão | O Sistema do Tatuador Profissional</title>", "<title>Ficha de anamnese | Luiz Art Tattoo</title>")
        .replace(
          'content="O sistema definitivo para a gestão de estúdios de tatuagem e tatuadores independentes."',
          'content="Preencha sua ficha de anamnese e termo antes da sessão com Luiz Art Tattoo."',
        )
        .replace('property="og:title" content="Noxus Gestão"', 'property="og:title" content="Ficha de anamnese | Luiz Art Tattoo"')
        .replace(
          'property="og:description" content="Sua arte merece uma gestão à altura. Agendas, financeiro e anamnese digital."',
          'property="og:description" content="Preencha antes da sua sessão: saúde, consentimento e assinatura digital."',
        )
        .replace('property="og:url" content="https://luizart-sistema-noxus.vercel.app/"', 'property="og:url" content="https://luizart-sistema-noxus.vercel.app/anamnese"')
        .replace('content="Noxus Gestão — gestão para tatuadores"', 'content="Ficha de anamnese — Luiz Art Tattoo"')
        .replaceAll("https://luizart-sistema-noxus.vercel.app/og-image.png", "https://luizart-sistema-noxus.vercel.app/og-anamnese.png")
        .replace('name="twitter:title" content="Noxus Gestão"', 'name="twitter:title" content="Ficha de anamnese | Luiz Art Tattoo"')
        .replace(
          'name="twitter:description" content="Sua arte merece uma gestão à altura. Agendas, financeiro e anamnese digital."',
          'name="twitter:description" content="Preencha antes da sua sessão: saúde, consentimento e assinatura digital."',
        );
      fs.writeFileSync(path.resolve(__dirname, "dist/anamnese.html"), html);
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
  plugins: [react(), noxusIconsPlugin(), anamnesisPreviewPlugin(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
