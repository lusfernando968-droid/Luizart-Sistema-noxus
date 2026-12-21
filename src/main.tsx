import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Auto-atualização: se um deploy novo subir enquanto o app está aberto
// (ex.: PWA no celular o dia todo), recarrega sozinho para não ficar
// preso numa versão antiga sem as funções novas.
if (import.meta.env.PROD) {
  const currentAsset = document
    .querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')
    ?.getAttribute("src");

  const checkForUpdate = async () => {
    try {
      const res = await fetch("/", { cache: "no-store" });
      if (!res.ok) return;
      const html = await res.text();
      const match = html.match(/src="(\/assets\/index-[^"]+\.js)"/);
      const latestAsset = match?.[1];
      if (
        latestAsset &&
        currentAsset &&
        latestAsset !== currentAsset &&
        sessionStorage.getItem("noxus-reloaded-for") !== latestAsset
      ) {
        sessionStorage.setItem("noxus-reloaded-for", latestAsset);
        window.location.reload();
      }
    } catch {
      // Sem rede ou erro transitório: tenta de novo no próximo ciclo.
    }
  };

  window.setInterval(checkForUpdate, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkForUpdate();
  });
}

createRoot(document.getElementById("root")!).render(<App />);
