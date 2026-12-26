import { supabase } from "@/integrations/supabase/client";
import { readLibrary } from "@/lib/library-storage";
import type { Game } from "@/lib/game-types";

export type LaunchResult = {
  ok: boolean;
  kind: "success" | "info" | "error";
  message: string;
  description?: string;
};

const prepareClipTarget = (g: Game) => {
  try {
    localStorage.setItem("rubix:active-clip-game", JSON.stringify(g));
    void window.rubix?.clips?.setTarget?.({ title: g.title, path: g.path });
  } catch {
    /* keep launching even if clip targeting is unavailable */
  }
};

const restartClipRecorderAfterLaunch = () => {
  window.setTimeout(() => window.dispatchEvent(new CustomEvent("rubix:clips-start-background")), 8000);
};

const done = (ok: boolean, title: string, via: string, error?: string): LaunchResult => {
  if (ok) {
    restartClipRecorderAfterLaunch();
    return { ok: true, kind: "success", message: `Launching ${title}${via}` };
  }
  return { ok: false, kind: "error", message: `Failed to launch ${title}`, description: error };
};

/**
 * The one place a library game is started, shared by Desktop Mode and Console Mode.
 * `args` only applies to games launched from a local .exe in the desktop app.
 */
const launchCheckedGame = async (g: Game, opts?: { args?: string; processChecked?: boolean }): Promise<LaunchResult> => {
  const native = window.rubix?.console;
  if (native?.sessions && !opts?.processChecked) {
    const scan = await native.sessions(readLibrary().map(game => ({ id: game.id, exePath: game.path, steamAppId: game.steamAppId })));
    if (!scan.ok) return { ok: false, kind: "error", message: "Could not check running games", description: "No duplicate was started. Check existing games with Alt+Tab." };
    const live = scan.sessions.find(s => s.id === g.id && s.running);
    if (live) {
      const resumed = await native.resumeGame?.({ exePath: live.exePath || g.path });
      return { ok: !!resumed?.ok, kind: "info", message: resumed?.ok ? `Resumed ${g.title}` : `${g.title} is already running`, description: resumed?.error || "No second instance was started." };
    }
  }
  const rubix = window.rubix;
  const desktop = !!rubix?.isElectron;

  if (desktop && g.epicAppName && g.epicCatalogNamespace && g.epicCatalogItemId) {
    const res = await rubix.epic.launch({
      appName: g.epicAppName,
      catalogNamespace: g.epicCatalogNamespace,
      catalogItemId: g.epicCatalogItemId,
    });
    return done(res.ok, g.title, " via Epic", res.error);
  }
  if (desktop && g.eaAppId) {
    const res = await rubix.ea.launch({ appId: g.eaAppId, contentId: g.eaContentId });
    return done(res.ok, g.title, " via EA app", res.error);
  }
  if (desktop && (g.xboxAppUserModelId || g.xboxPackageFamilyName)) {
    const res = await rubix.xbox.launch({
      appUserModelId: g.xboxAppUserModelId,
      packageFamilyName: g.xboxPackageFamilyName,
    });
    return done(res.ok, g.title, " via Xbox", res.error);
  }
  if (desktop && g.riotProductId) {
    const res = await rubix.riot.launch({
      productId: g.riotProductId,
      patchline: g.riotPatchline,
      clientPath: g.riotClientPath,
    });
    return done(res.ok, g.title, " via Riot", res.error);
  }

  if (!g.path) {
    return {
      ok: false,
      kind: "info",
      message: `No launch path set for ${g.title}`,
      description: "Edit the game to add a path or URL.",
    };
  }
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(g.path);
  if (desktop) {
    const args = opts?.args?.trim();
    if (args && !isUrl && rubix.console?.launchWithArgs) {
      const res = await rubix.console.launchWithArgs({ path: g.path, args });
      return done(res.ok, g.title, "", res.error);
    }
    const res = await rubix.launchGame(g.path);
    return done(res.ok, g.title, "", res.error);
  }
  if (isUrl) {
    window.open(g.path, "_blank");
    return { ok: true, kind: "success", message: `Opening ${g.title}` };
  }
  return {
    ok: false,
    kind: "error",
    message: "Local files can only be launched in the desktop app",
    description: "Build the RUBIX desktop app to launch .exe files.",
  };
};

const launchingIds = new Set<string>();
/** Serialize starts for the same permanent game ID across both interfaces. */
export const launchLibraryGame = async (g: Game, opts?: { args?: string; processChecked?: boolean }): Promise<LaunchResult> => {
  if (launchingIds.has(g.id)) return { ok: false, kind: "info", message: "This game launch is already being checked", description: "No duplicate was started." };
  launchingIds.add(g.id);
  try {
    const result = await launchCheckedGame(g, opts);
    if (result.ok && result.kind === "success") {
      prepareClipTarget(g);
      void (async () => {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) await (await import("@/lib/passport")).recordGameLaunch(user.id, g);
      })().catch(() => console.warn("Could not start playtime tracking"));
    }
    return result;
  } catch (e) {
    return {ok:false, kind:"error",message:"Could not start game", description:String(e)};
  }
  finally { launchingIds.delete(g.id); }
};
