// Type declaration for Electron bridge exposed via preload.cjs (incl. Epic + EA)
export {};

export type EpicScanGame = {
  appName: string;
  displayName: string;
  installLocation: string;
  launchExecutable: string;
  catalogNamespace: string;
  catalogItemId: string;
  installSize: number;
  image: string;
};

export type EpicLaunchPayload = {
  appName: string;
  catalogNamespace: string;
  catalogItemId: string;
};

export type EaScanGame = {
  appId: string;
  contentId: string;
  displayName: string;
  installLocation: string;
  installSize: number;
};

export type EaLaunchPayload = {
  appId: string;
  contentId?: string;
};

export type XboxScanGame = {
  packageFamilyName: string;
  appUserModelId: string;
  displayName: string;
  installLocation: string;
  publisher: string;
  installSize: number;
  logo: string;
};

export type XboxLaunchPayload = {
  appUserModelId?: string;
  packageFamilyName?: string;
};

export type RiotScanGame = {
  productId: string;
  patchline: string;
  displayName: string;
  installLocation: string;
  clientPath: string;
  installSize: number;
};

export type RiotLaunchPayload = {
  productId: string;
  patchline?: string;
  clientPath?: string;
};

export type UpdaterStatus =
  | { status: "checking"; payload?: undefined }
  | { status: "available"; payload: { version: string } }
  | { status: "not-available"; payload: { version?: string } }
  | { status: "downloading"; payload: { percent: number; bytesPerSecond: number; transferred: number; total: number } }
  | { status: "downloaded"; payload: { version: string; releaseName: string; releaseNotes: string; releaseDate: string } }
  | { status: "error"; payload: { message: string } };

export type ClipsFfmpegStatus = {
  state: "idle" | "starting" | "recording" | "error";
  encoder: { name: string; label: string; kind: string } | null;
  error: string;
  args?: string[];
  segments: number;
  sessionDir: string | null;
};

declare global {
  interface Window {
    rubix?: {
      isElectron: true;
      launchGame: (target: string) => Promise<{ ok: boolean; error?: string; method?: string }>;
      pickExecutable: () => Promise<string | null>;
      /** Console Mode native integration (electron/console.cjs). Absent in older desktop builds. */
      console?: {
        onLiveGames?: (fn: (ids: string[]) => void) => () => void;
        playerLocalConnect?: (userId: string) => Promise<{ ok: boolean; deviceId?: string; error?: string }>;
        playerLocalSend?: (command: unknown) => Promise<{ ok: boolean }>;
        playerLocalDisconnect?: () => Promise<{ ok: boolean }>;
        onPlayerLocalEvent?: (cb: (event: { type: string; payload?: unknown }) => void) => () => void;
        artworkDiscover?: (payload: { title: string; steamAppId?: number }) => Promise<{ ok: boolean; dataUrl?: string; source?: string; error?: string }>;
        artworkGet?: (payload: { url: string; refresh?: boolean }) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
        sessions?: (games: { id: string; exePath?: string; steamAppId?: number }[]) => Promise<{ ok: boolean; error?: string; freeMem?: number; totalMem?: number; sessions: { id: string; running: boolean; supported: boolean; window: boolean; startedAt: number; lastSeenAt: number; memory?: number; cpuSeconds?: number; responsive?: boolean; exePath?: string; pid?: number; processStartedAt?: number }[] }>;
        resumeGame?: (payload: { exePath?: string }) => Promise<{ ok: boolean; error?: string }>;
        closeGame?: (payload: { exePath?: string }) => Promise<{ ok: boolean; error?: string }>;
        controllerBattery?: () => Promise<{ ok: boolean; error?: string; controllers?: { index: number; wired: boolean; level: string }[]; dualsense?: { percent: number; charging: boolean; bluetooth: boolean }[] }>;
        overlayMode?: (open: boolean) => Promise<{ ok: boolean }>;
        /** Borrows the main window borderless and full screen while a game splash shows. Absent before 1.9.3. */
        splashMode?: (on: boolean) => Promise<{ ok: boolean }>;
        /** Read-only search of the game's own folder for a splash image such as xbs_splash.png. */
        splashDetect?: (payload: { exePath?: string; steamAppId?: number }) => Promise<{ ok: boolean; found?: boolean; name?: string; dataUrl?: string; error?: string }>;
        onOverlayFrame?: (cb: (dataUrl: string | null) => void) => () => void;
        gameStatus?: (payload: { exePath?: string }) => Promise<import("@/console/native").GameNativeStatus>;
        pauseGame?: (payload: { exePath?: string }) => Promise<{ ok: boolean; error?: string }>;
        unpauseGame?: (payload: { exePath?: string }) => Promise<{ ok: boolean; error?: string }>;
        setGameVolume?: (payload: { exePath?: string; value: number }) => Promise<{ ok: boolean; error?: string }>;
        homeWatch?: (on: boolean) => Promise<{ ok: boolean; error?: string; xbox?: boolean }>;

        windowState: () => Promise<{ ok: boolean; fullscreen?: boolean; minimized?: boolean; focused?: boolean }>;
        setFullscreen: (value: boolean) => Promise<{ ok: boolean; fullscreen?: boolean }>;
        minimize: () => Promise<{ ok: boolean }>;
        restore: () => Promise<{ ok: boolean }>;
        getStartup: () => Promise<{ ok: boolean; openAtLogin?: boolean; error?: string }>;
        setStartup: (value: boolean) => Promise<{ ok: boolean; openAtLogin?: boolean; error?: string }>;
        power: (action: "sleep" | "restart" | "shutdown") => Promise<{ ok: boolean; error?: string }>;
        getVolume: () => Promise<{ ok: boolean; volume?: number; error?: string }>;
        setVolume: (value: number) => Promise<{ ok: boolean; volume?: number; error?: string }>;
        storage: () => Promise<{ ok: boolean; drives: Array<{ name: string; total: number; free: number }> }>;
        systemInfo: () => Promise<{
          ok: boolean; hostname: string; platform: string; cpu: string;
          totalMem: number; freeMem: number; appVersion: string;
        }>;
        steamInstalled: () => Promise<{ ok: boolean; appIds?: number[]; error?: string }>;
        gameRunning: (payload: { steamAppId?: number; exePath?: string }) => Promise<{
          ok: boolean; supported: boolean; running: boolean;
        }>;
        launchWithArgs: (payload: { path: string; args: string }) => Promise<{ ok: boolean; error?: string }>;
        setOverlayShortcut: (accel: string | null) => Promise<{ ok: boolean; accelerator?: string | null; error?: string }>;
        onOverlayShortcut: (cb: () => void) => () => void;
        /** Automatic soundtrack lookups (electron/khinsider.cjs). Absent before 1.9.0. */
        ostSearch?: (query: string) => Promise<{
          ok: boolean; error?: string;
          albums?: Array<{ slug: string; title: string; platforms?: string; type?: string; year?: string }>;
        }>;
        ostAlbum?: (slug: string) => Promise<{
          ok: boolean; error?: string; title?: string;
          tracks?: Array<{ name: string; path: string; seconds: number }>;
        }>;
        ostTrack?: (payload: { path: string; fresh?: boolean }) => Promise<{ ok: boolean; error?: string; url?: string }>;
      };
      epic: {
        scanInstalled: () => Promise<{
          ok: boolean;
          scannedDir: string | null;
          games: EpicScanGame[];
          error?: string;
        }>;
        launch: (payload: EpicLaunchPayload) => Promise<{ ok: boolean; error?: string }>;
      };
      ea: {
        scanInstalled: () => Promise<{
          ok: boolean;
          scannedDir: string | null;
          games: EaScanGame[];
          error?: string;
        }>;
        launch: (payload: EaLaunchPayload) => Promise<{ ok: boolean; error?: string }>;
      };
      xbox: {
        scanInstalled: () => Promise<{
          ok: boolean;
          scannedDir: string | null;
          games: XboxScanGame[];
          error?: string;
        }>;
        launch: (payload: XboxLaunchPayload) => Promise<{ ok: boolean; error?: string }>;
      };
      riot: {
        scanInstalled: () => Promise<{
          ok: boolean;
          scannedDir: string | null;
          games: RiotScanGame[];
          error?: string;
        }>;
        launch: (payload: RiotLaunchPayload) => Promise<{ ok: boolean; error?: string }>;
      };
      updater: {
        check: () => Promise<{ ok: boolean; version?: string; error?: string }>;
        install: () => Promise<{ ok: boolean }>;
        getVersion: () => Promise<{ version: string }>;
        getPendingReleaseNotes: () => Promise<{
          version: string;
          releaseName: string;
          releaseNotes: string;
          releaseDate: string;
        } | null>;
        clearPendingReleaseNotes: () => Promise<{ ok: boolean }>;
        onStatus: (cb: (data: UpdaterStatus) => void) => () => void;
      };
      screenshots: {
        capture: () => Promise<
          | { ok: true; dataUrl: string; width: number; height: number }
          | { ok: false; error: string }
        >;
        onCaptured: (
          cb: (data: { dataUrl: string; width: number; height: number }) => void,
        ) => () => void;
      };
      clips: {
        setTarget: (target: { title?: string; path?: string } | null) => Promise<{ ok: boolean }>;
        getSource: () => Promise<
          | { ok: true; sourceId: string; displayId: string; name?: string }
          | { ok: false; error: string }
        >;
        listDisplays: () => Promise<{
          ok: boolean;
          displays: Array<{
            id: string;
            label: string;
            width: number;
            height: number;
            isPrimary: boolean;
            isCursor: boolean;
          }>;
          error?: string;
        }>;
        listAudioDevices: () => Promise<{
          ok: boolean;
          devices: Array<{ id: string; label: string }>;
          error?: string;
        }>;
        setPreferredDisplay: (displayId: string | null) => Promise<{ ok: boolean }>;
        onSaveTrigger: (
          cb: (data: { triggeredAt: number }) => void,
        ) => () => void;
        ffmpeg: {
          probe: () => Promise<{
            ok: boolean;
            ffmpeg: { ok: boolean; path: string; version?: string; error?: string };
            encoders: {
              selected: { name: string; label: string; kind: string; vendor: string } | null;
              tested: Array<{ name: string; label: string; kind: string; ok: boolean; reason?: string }>;
              error?: string;
            };
          }>;
          start: (opts: Record<string, unknown>) => Promise<{
            ok: boolean;
            encoder?: { name: string; label: string; kind: string } | null;
            error?: string;
            alreadyRunning?: boolean;
          }>;
          stop: () => Promise<{ ok: boolean; error?: string }>;
          status: () => Promise<ClipsFfmpegStatus>;
          save: (opts: { seconds?: number }) => Promise<
            | { ok: true; buffer: ArrayBuffer; mimeType: string; durationSeconds: number; path: string }
            | { ok: false; error: string }
          >;
          discard: (path: string) => Promise<{ ok: boolean }>;
          onStatus: (cb: (s: ClipsFfmpegStatus) => void) => () => void;
        };
      };
      hotkeys: {
        set: (map: Record<string, string>) => Promise<{
          ok: boolean;
          active: Record<string, string>;
          results: Record<string, { ok: boolean; accelerator?: string; error?: string }>;
        }>;
        get: () => Promise<{ ok: boolean; active: Record<string, string> }>;
        onFired: (cb: (data: { action: string; at: number }) => void) => () => void;
      };
      mods: {
        pickFolder: (
          gameKey: string,
          title?: string,
          mode?: "ksp" | "root",
        ) => Promise<{ ok: boolean; gameDataDir?: string; canceled?: boolean; error?: string }>;
        setFolder: (
          gameKey: string,
          path: string,
        ) => Promise<{ ok: boolean; gameDataDir?: string; error?: string }>;
        getFolder: (
          gameKey: string,
        ) => Promise<{ ok: boolean; gameDataDir: string | null }>;
        listConfigured: () => Promise<{ ok: boolean; configured: Record<string, string> }>;
        removeFolder: (gameKey: string) => Promise<{ ok: boolean }>;
        validatePath: (payload: {
          path: string;
          signatureFiles: string[];
        }) => Promise<{ ok: boolean; matched?: string | null; reason?: string }>;
        autoDetect: (adapter: {
          steamAppId?: number;
          signatureFiles: string[];
          userPathHints: string[];
        }) => Promise<{
          ok: boolean;
          candidates: Array<{
            source: string;
            path: string;
            valid: boolean;
            matched: string | null;
          }>;
        }>;
        listInstalled: (
          gameKey: string,
        ) => Promise<{
          ok: boolean;
          installed: Record<
            string,
            {
              modId: string;
              modName: string;
              version: string;
              versionId: number;
              installSubdir?: string;
              installedAt: string;
              files: string[];
            }
          >;
        }>;
        install: (payload: {
          gameKey: string;
          modId: string;
          modName: string;
          version: string;
          versionId: number;
          downloadUrl: string;
          stripHint?: string;
          installSubdir?: string;
        }) => Promise<{ ok: boolean; files?: number; error?: string }>;
        uninstall: (
          gameKey: string,
          modId: string,
        ) => Promise<{ ok: boolean; removed?: number; error?: string }>;
        openFolder: (gameKey: string) => Promise<{ ok: boolean; error?: string }>;
      };
      minecraft: {
        env: () => Promise<{ ok: boolean; root?: string; java?: { ok: boolean; version?: string; path?: string; error?: string } }>;
        listInstances: () => Promise<{ ok: boolean; instances: any[]; error?: string }>;
        getInstance: (name: string) => Promise<{ ok: boolean; instance?: any; installed?: Record<string, any>; error?: string }>;
        createInstance: (p: { name: string; mcVersion: string; loader: string; loaderVersion: string }) => Promise<{ ok: boolean; instance?: any; error?: string }>;
        renameInstance: (from: string, to: string) => Promise<{ ok: boolean; error?: string }>;
        duplicateInstance: (name: string, newName: string) => Promise<{ ok: boolean; error?: string }>;
        deleteInstance: (name: string) => Promise<{ ok: boolean; error?: string }>;
        openInstanceFolder: (name: string) => Promise<{ ok: boolean; error?: string }>;
        updateInstance: (name: string, patch: Record<string, unknown>) => Promise<{ ok: boolean; instance?: any; error?: string }>;
        installMod: (p: {
          instance: string; projectId: number; fileId: number; fileName: string;
          name: string; downloadUrl: string; dependencies?: number[];
        }) => Promise<{ ok: boolean; error?: string }>;
        uninstallMod: (instance: string, projectId: number) => Promise<{ ok: boolean; error?: string }>;
        toggleMod: (instance: string, projectId: number, enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
        importModpack: (instanceName?: string) => Promise<{ ok: boolean; canceled?: boolean; error?: string; instance?: string; mcVersion?: string; loader?: string; loaderVersion?: string; files?: Array<{ projectID: number; fileID: number; required: boolean }> }>;
        listPacks: (instance: string, kind: "resourcepack" | "shader") => Promise<{ ok: boolean; packs: any[]; folder?: string; error?: string }>;
        installPack: (payload: { instance: string; kind: "resourcepack" | "shader"; projectId?: string | null; versionId?: string | null; fileName: string; name: string; downloadUrl: string; replace?: "replace" | "keep-both" }) => Promise<{ ok: boolean; conflict?: boolean; fileName?: string; error?: string }>;
        uninstallPack: (instance: string, kind: "resourcepack" | "shader", key: string) => Promise<{ ok: boolean; error?: string }>;
        togglePack: (instance: string, kind: "resourcepack" | "shader", key: string, enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
        detectShaderRenderer: (instance: string) => Promise<{ ok: boolean; hasRenderer: boolean; renderers: string[]; error?: string }>;
        launch: (name: string) => Promise<{ ok: boolean; error?: string; needsSignIn?: boolean; pid?: number; logPath?: string; gameDir?: string }>;
        whoami: () => Promise<{ ok: boolean; account: { uuid: string; name: string } | null; error?: string }>;
        signInStart: () => Promise<{ ok: boolean; userCode?: string; verificationUri?: string; expiresIn?: number; error?: string }>;
        signInCancel: () => Promise<{ ok: boolean }>;
        signOut: () => Promise<{ ok: boolean }>;
        onSignInComplete: (
          cb: (data: { ok: boolean; account?: { uuid: string; name: string }; error?: string }) => void,
        ) => () => void;
        onProgress: (
          cb: (data: { phase: string; done: number; total: number; current?: string; logPath?: string }) => void,
        ) => () => void;
      };
    };
  }
}
