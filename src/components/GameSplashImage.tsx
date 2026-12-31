import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { resolveMediaUrl } from "@/console/customization";
import { SPLASH_FIT_CLASS, type ResolvedSplash } from "@/lib/game-splash";

/** When each image's slow zoom began, kept only while that splash is on screen (and for a moment after, for the fade-out copy). */
const zoomStarts = new Map<string, { at: number; users: number }>();
const holdZoom = (src: string) => {
  const entry = zoomStarts.get(src) ?? { at: Date.now(), users: 0 };
  entry.users += 1;
  zoomStarts.set(src, entry);
  return entry.at;
};
const releaseZoom = (src: string) => {
  const entry = zoomStarts.get(src);
  if (!entry) return;
  entry.users -= 1;
  window.setTimeout(() => { if (entry.users <= 0 && zoomStarts.get(src) === entry) zoomStarts.delete(src); }, 1500);
};

/** The splash image itself, filling its (positioned) parent. Used by both interfaces and by the previews. */
export const GameSplashImage = ({ splash, onError, className }: { splash: ResolvedSplash; onError?: () => void; className?: string }) => {
  // The slow zoom is timed from when this splash first appeared, so the fading copy carries on instead of jumping back.
  const [zoomDelay, setZoomDelay] = useState("0ms");
  useEffect(() => {
    setZoomDelay(`${Math.min(0, holdZoom(splash.src) - Date.now())}ms`);
    return () => releaseZoom(splash.src);
  }, [splash.src]);
  const [url, setUrl] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let live = true;
    setUrl(null);
    setShown(false);
    resolveMediaUrl(splash.src)
      .then((u) => live && setUrl(u))
      .catch(() => live && onError?.());
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splash.src]);
  return (
    <div className={cn("absolute inset-0 overflow-hidden bg-background", className)}>
      {url && (
        <div key={url} className="game-splash-zoom h-full w-full" style={{ animationDelay: zoomDelay }}>
          <img
            src={url}
            alt=""
            draggable={false}
            onLoad={() => setShown(true)}
            onError={onError}
            className={cn("h-full w-full transition-opacity duration-700 ease-out", SPLASH_FIT_CLASS[splash.fit], shown ? "opacity-100" : "opacity-0")}
          />
        </div>
      )}
      {splash.indicator && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-foreground/10" role="progressbar" aria-label="Loading">
          <div className="console-launch-pulse h-full w-1/4 rounded-full bg-foreground/80" />
        </div>
      )}
    </div>
  );
};
