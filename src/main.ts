import { loadDefaultContent } from "./content/index.js";
import { DebugPanel } from "./debug/debug-panel.js";
import { WebPlatform } from "./platform/web-platform.js";
import { AssetCache } from "./view/asset-cache.js";
import { IslandGame } from "./view/island-game.js";

async function bootstrap(): Promise<void> {
  const host = document.getElementById("app");
  if (host === null) {
    throw new Error("Missing #app container.");
  }

  const platform = new WebPlatform(host);
  const content = loadDefaultContent();
  const assets = await AssetCache.preloadAll(platform);

  const game = new IslandGame(platform, assets, content);
  const debugPanel = import.meta.env.DEV
    ? new DebugPanel(
        host,
        () => game.world,
        (kind) => {
          game.startDebugPlacement(kind);
        },
      )
    : null;

  game.start();

  if (import.meta.env.DEV) {
    (window as unknown as { fafagameDebug?: IslandGame }).fafagameDebug = game;
  }

  if (import.meta.hot !== undefined) {
    import.meta.hot.dispose(() => {
      debugPanel?.dispose();
      game.dispose();
    });
  }
}

void bootstrap();
