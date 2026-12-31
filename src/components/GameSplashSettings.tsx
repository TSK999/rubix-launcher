import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { Game } from "@/lib/game-types";
import { useCustomizations } from "@/console/customization";
import { GameSplashImage } from "@/components/GameSplashImage";
import { SPLASH_ACCEPT, SPLASH_FITS, SPLASH_MAX_SECONDS, canDetectSplash, detectSplash, ensureDetectedSplash, removeSplash, saveSplashFile, splashOf, updateSplash } from "@/lib/game-splash";

/** Desktop Mode's editor for a game's splash screen. Shares its settings with Console Mode. */
export const GameSplashSettings = ({ game }: { game: Game }) => {
  const splash = splashOf(useCustomizations()[game.id]);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const detectable = canDetectSplash(game);

  useEffect(() => {
    void ensureDetectedSplash(game);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  const choose = async (file?: File) => {
    if (!file) return;
    const res = await saveSplashFile(game.id, file);
    if (res.ok) toast.success("Splash screen updated");
    else toast.error("Splash not changed", { description: res.error });
  };
  const find = async () => {
    setBusy(true);
    const res = await detectSplash(game);
    setBusy(false);
    if (res === "applied") toast.success("Splash image found and copied", { description: "The file in the game folder is unchanged." });
    else if (res === "none") toast("No splash image was found in this game's folder");
    else toast.error("The game folder could not be searched");
  };

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-secondary/30 p-4" aria-label="Splash screen">
      <div>
        <h3 className="text-sm font-semibold">Splash screen</h3>
        <p className="text-xs text-muted-foreground">
          Shown full screen from Play until the game window is ready. PNG, JPG or WebP. Changes here save straight away.
        </p>
      </div>
      <input
        ref={input}
        type="file"
        accept={SPLASH_ACCEPT}
        className="hidden"
        aria-label="Splash image file"
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {splash && (
        <div className="relative aspect-video overflow-hidden rounded-xl border border-border" data-testid="splash-preview">
          <GameSplashImage splash={splash} />
        </div>
      )}
      {splash && (
        <p className="truncate text-xs text-muted-foreground">
          {splash.name ?? "Uploaded image"}
          {splash.detected ? " · copied from the game folder" : ""}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" className="rounded-xl" onClick={() => input.current?.click()}>
          {splash ? "Replace image" : "Choose image"}
        </Button>
        {detectable && (
          <Button type="button" variant="secondary" className="rounded-xl" disabled={busy} onClick={() => void find()}>
            {busy ? "Searching…" : "Find in game folder"}
          </Button>
        )}
        {splash && (
          <Button type="button" variant="ghost" className="rounded-xl" onClick={() => void removeSplash(game.id).then((ok) => ok && toast("Splash screen removed"))}>
            Remove
          </Button>
        )}
      </div>
      {splash && (
        <>
          <div className="space-y-2">
            <Label>Scaling</Label>
            <div className="flex gap-2" role="radiogroup" aria-label="Scaling">
              {SPLASH_FITS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={splash.fit === f.value}
                  title={f.hint}
                  onClick={() => updateSplash(game.id, { fit: f.value })}
                  className={`flex-1 rounded-xl border px-3 py-2 text-sm transition-colors ${
                    splash.fit === f.value
                      ? "border-primary bg-primary text-primary-foreground shadow-[var(--glow-primary)]"
                      : "border-border bg-secondary text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="splash-indicator">Loading indicator</Label>
            <Switch id="splash-indicator" checked={splash.indicator} onCheckedChange={(v) => updateSplash(game.id, { indicator: v })} />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Minimum display time</Label>
              <span className="text-sm tabular-nums text-muted-foreground">{splash.minSeconds}s</span>
            </div>
            <Slider aria-label="Minimum display time" min={0} max={SPLASH_MAX_SECONDS} step={1} value={[splash.minSeconds]} onValueChange={([v]) => updateSplash(game.id, { minSeconds: v })} />
          </div>
        </>
      )}
    </section>
  );
};
