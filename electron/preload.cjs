const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("rubix", {
  isElectron: true,
  launchGame: (target) => ipcRenderer.invoke("launch-game", target),
  pickExecutable: () => ipcRenderer.invoke("pick-executable"),
  epic: {
    scanInstalled: () => ipcRenderer.invoke("epic:scan-installed"),
    launch: (payload) => ipcRenderer.invoke("epic:launch", payload),
  },
  ea: {
    scanInstalled: () => ipcRenderer.invoke("ea:scan-installed"),
    launch: (payload) => ipcRenderer.invoke("ea:launch", payload),
  },
  xbox: {
    scanInstalled: () => ipcRenderer.invoke("xbox:scan-installed"),
    launch: (payload) => ipcRenderer.invoke("xbox:launch", payload),
  },
  riot: {
    scanInstalled: () => ipcRenderer.invoke("riot:scan-installed"),
    launch: (payload) => ipcRenderer.invoke("riot:launch", payload),
  },
  screenshots: {
    capture: () => ipcRenderer.invoke("screenshots:capture"),
    onCaptured: (cb) => {
      const handler = (_evt, data) => cb(data);
      ipcRenderer.on("screenshots:captured", handler);
      return () => ipcRenderer.removeListener("screenshots:captured", handler);
    },
  },
  clips: {
    setTarget: (target) => ipcRenderer.invoke("clips:set-target", target),
    getSource: () => ipcRenderer.invoke("clips:get-source"),
    listDisplays: () => ipcRenderer.invoke("clips:list-displays"),
    listAudioDevices: () => ipcRenderer.invoke("clips:list-audio-devices"),
    setPreferredDisplay: (displayId) =>
      ipcRenderer.invoke("clips:set-preferred-display", displayId),
    onSaveTrigger: (cb) => {
      const handler = (_evt, data) => cb(data);
      ipcRenderer.on("clips:save-trigger", handler);
      return () => ipcRenderer.removeListener("clips:save-trigger", handler);
    },
    ffmpeg: {
      probe: () => ipcRenderer.invoke("clips:ffmpeg-probe"),
      start: (opts) => ipcRenderer.invoke("clips:ffmpeg-start", opts),
      stop: () => ipcRenderer.invoke("clips:ffmpeg-stop"),
      status: () => ipcRenderer.invoke("clips:ffmpeg-status"),
      save: (opts) => ipcRenderer.invoke("clips:ffmpeg-save", opts),
      discard: (p) => ipcRenderer.invoke("clips:ffmpeg-discard", p),
      onStatus: (cb) => {
        const handler = (_evt, data) => cb(data);
        ipcRenderer.on("clips:ffmpeg-status", handler);
        return () => ipcRenderer.removeListener("clips:ffmpeg-status", handler);
      },
    },
  },
  hotkeys: {
    set: (map) => ipcRenderer.invoke("hotkeys:set", map),
    get: () => ipcRenderer.invoke("hotkeys:get"),
    onFired: (cb) => {
      const handler = (_evt, data) => cb(data);
      ipcRenderer.on("hotkeys:fired", handler);
      return () => ipcRenderer.removeListener("hotkeys:fired", handler);
    },
  },
  updater: {
    check: () => ipcRenderer.invoke("updater:check"),
    install: () => ipcRenderer.invoke("updater:install"),
    getVersion: () => ipcRenderer.invoke("updater:get-version"),
    getPendingReleaseNotes: () => ipcRenderer.invoke("updater:get-pending-notes"),
    clearPendingReleaseNotes: () => ipcRenderer.invoke("updater:clear-pending-notes"),
    onStatus: (cb) => {
      const handler = (_evt, data) => cb(data);
      ipcRenderer.on("updater:status", handler);
      return () => ipcRenderer.removeListener("updater:status", handler);
    },
  },
  console: {
    onLiveGames: cb => {
      const listener = (_, ids) => cb(ids);
      ipcRenderer.on("console:live-games",listener);
      return () => ipcRenderer.removeListener("console:live-games",listener);
    },
    playerLocalConnect: (userId) => ipcRenderer.invoke("console:player-local-connect", userId),
    playerLocalSend: (command) => ipcRenderer.invoke("console:player-local-send", command),
    playerLocalDisconnect: () => ipcRenderer.invoke("console:player-local-disconnect"),
    onPlayerLocalEvent: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("console:player-local-event", handler);
      return () => ipcRenderer.removeListener("console:player-local-event", handler);
    },
    artworkDiscover: (payload) => ipcRenderer.invoke("console:artwork-discover", payload),
    artworkGet: (payload) => ipcRenderer.invoke("console:artwork-get", payload),
    sessions: (games) => ipcRenderer.invoke("console:sessions", games),
    resumeGame: (payload) => ipcRenderer.invoke("console:resume-game", payload),
    closeGame: (payload) => ipcRenderer.invoke("console:close-game", payload),
    controllerBattery: () => ipcRenderer.invoke("console:controller-battery"),
    overlayMode: (open) => ipcRenderer.invoke("console:overlay-mode", open),
    splashMode: (on) => ipcRenderer.invoke("console:splash-mode", on),
    splashDetect: (payload) => ipcRenderer.invoke("console:splash-detect", payload),
    gameStatus: (payload) => ipcRenderer.invoke("console:game-status", payload),
    pauseGame: (payload) => ipcRenderer.invoke("console:pause-game", payload),
    unpauseGame: (payload) => ipcRenderer.invoke("console:unpause-game", payload),
    setGameVolume: (payload) => ipcRenderer.invoke("console:game-volume", payload),
    homeWatch: (on) => ipcRenderer.invoke("console:home-watch", on),
    windowState: () => ipcRenderer.invoke("console:window-state"),
    setFullscreen: (value) => ipcRenderer.invoke("console:set-fullscreen", value),
    minimize: () => ipcRenderer.invoke("console:minimize"),
    restore: () => ipcRenderer.invoke("console:restore"),
    getStartup: () => ipcRenderer.invoke("console:get-startup"),
    setStartup: (value) => ipcRenderer.invoke("console:set-startup", value),
    power: (action) => ipcRenderer.invoke("console:power", action),
    getVolume: () => ipcRenderer.invoke("console:volume-get"),
    setVolume: (value) => ipcRenderer.invoke("console:volume-set", value),
    storage: () => ipcRenderer.invoke("console:storage"),
    systemInfo: () => ipcRenderer.invoke("console:system-info"),
    steamInstalled: () => ipcRenderer.invoke("console:steam-installed"),
    gameRunning: (payload) => ipcRenderer.invoke("console:game-running", payload),
    launchWithArgs: (payload) => ipcRenderer.invoke("console:launch-with-args", payload),
    setOverlayShortcut: (accel) => ipcRenderer.invoke("console:set-overlay-shortcut", accel),
    ostSearch: (query) => ipcRenderer.invoke("console:ost-search", query),
    ostAlbum: (slug) => ipcRenderer.invoke("console:ost-album", slug),
    ostTrack: (payload) => ipcRenderer.invoke("console:ost-track", payload),
    onOverlayFrame: (cb) => {
      const handler = (_e, data) => cb(typeof data === "string" ? data : null);
      ipcRenderer.on("console:overlay-frame", handler);
      return () => ipcRenderer.removeListener("console:overlay-frame", handler);
    },
    onOverlayShortcut: (cb) => {
      const handler = () => cb();
      ipcRenderer.on("console:overlay-shortcut", handler);
      return () => ipcRenderer.removeListener("console:overlay-shortcut", handler);
    },
  },
  mods: {
    pickFolder: (gameKey, title, mode) =>
      ipcRenderer.invoke("mods:pick-folder", { gameKey, title, mode }),
    setFolder: (gameKey, path) =>
      ipcRenderer.invoke("mods:set-folder", { gameKey, path }),
    getFolder: (gameKey) => ipcRenderer.invoke("mods:get-folder", { gameKey }),
    listConfigured: () => ipcRenderer.invoke("mods:list-configured"),
    removeFolder: (gameKey) =>
      ipcRenderer.invoke("mods:remove-folder", { gameKey }),
    validatePath: (payload) => ipcRenderer.invoke("mods:validate-path", payload),
    autoDetect: (adapter) => ipcRenderer.invoke("mods:auto-detect", adapter),
    listInstalled: (gameKey) =>
      ipcRenderer.invoke("mods:list-installed", { gameKey }),
    install: (payload) => ipcRenderer.invoke("mods:install", payload),
    uninstall: (gameKey, modId) =>
      ipcRenderer.invoke("mods:uninstall", { gameKey, modId }),
    openFolder: (gameKey) => ipcRenderer.invoke("mods:open-folder", { gameKey }),
  },
  minecraft: {
    env: () => ipcRenderer.invoke("mc:env"),
    listInstances: () => ipcRenderer.invoke("mc:list-instances"),
    getInstance: (name) => ipcRenderer.invoke("mc:get-instance", { name }),
    createInstance: (payload) => ipcRenderer.invoke("mc:create-instance", payload),
    renameInstance: (from, to) => ipcRenderer.invoke("mc:rename-instance", { from, to }),
    duplicateInstance: (name, newName) => ipcRenderer.invoke("mc:duplicate-instance", { name, newName }),
    deleteInstance: (name) => ipcRenderer.invoke("mc:delete-instance", { name }),
    openInstanceFolder: (name) => ipcRenderer.invoke("mc:open-instance-folder", { name }),
    updateInstance: (name, patch) => ipcRenderer.invoke("mc:update-instance", { name, patch }),
    installMod: (payload) => ipcRenderer.invoke("mc:install-mod", payload),
    uninstallMod: (instance, projectId) => ipcRenderer.invoke("mc:uninstall-mod", { instance, projectId }),
    toggleMod: (instance, projectId, enabled) => ipcRenderer.invoke("mc:toggle-mod", { instance, projectId, enabled }),
    importModpack: (instanceName) => ipcRenderer.invoke("mc:import-modpack", { instanceName }),
    listPacks: (instance, kind) => ipcRenderer.invoke("mc:list-packs", { instance, kind }),
    installPack: (payload) => ipcRenderer.invoke("mc:install-pack", payload),
    uninstallPack: (instance, kind, key) => ipcRenderer.invoke("mc:uninstall-pack", { instance, kind, key }),
    togglePack: (instance, kind, key, enabled) => ipcRenderer.invoke("mc:toggle-pack", { instance, kind, key, enabled }),
    detectShaderRenderer: (instance) => ipcRenderer.invoke("mc:detect-shader-renderer", { instance }),
    launch: (name) => ipcRenderer.invoke("mc:launch", { name }),
    whoami: () => ipcRenderer.invoke("mc:whoami"),
    signInStart: () => ipcRenderer.invoke("mc:sign-in-start"),
    signInCancel: () => ipcRenderer.invoke("mc:sign-in-cancel"),
    signOut: () => ipcRenderer.invoke("mc:sign-out"),
    onSignInComplete: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("mc:sign-in-complete", handler);
      return () => ipcRenderer.removeListener("mc:sign-in-complete", handler);
    },
    onProgress: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("mc:progress", handler);
      return () => ipcRenderer.removeListener("mc:progress", handler);
    },
  },
});
