import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { resolveMediaUrl } from "@/console/customization";
import { SPLASH_FIT_CLASS, type ResolvedSplash } from "@/lib/game-splash";

/** The splash image itself, filling its (positioned) parent. Used by both interfaces and by the previews. */
export const GameSplashImage = ({ splash, onError, className }: { splash: ResolvedSplash; onError?: () => void; className?: string }) => {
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
        <img
          src={url}
          alt=""
          draggable={false}
          onLoad={() => setShown(true)}
          onError={onError}
          className={cn("h-full w-full transition-opacity duration-500", SPLASH_FIT_CLASS[splash.fit], shown ? "opacity-100" : "opacity-0")}
        />
      )}
      {splash.indicator && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-foreground/10" role="progressbar" aria-label="Loading">
          <div className="console-launch-pulse h-full w-1/4 rounded-full bg-foreground/80" />
        </div>
      )}
    </div>
  );
};
