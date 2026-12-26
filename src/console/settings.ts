import { toast } from "sonner";
import { writeLocalJson } from "@/lib/library-storage";
import { useSyncExternalStore } from "react";

export type WidgetId =
  | "recent"
  | "playtime"
  | "friends"
  | "achievements"
  | "downloads"
  | "recommendations"
  | "controller"
  | "system"
  | "screenshots"
  | "music";

export const ALL_WIDGETS: { id: WidgetId; label: string }[] = [
  { id: "recent", label: "Recently played" },
  { id: "playtime", label: "Total playtime" },
  { id: "friends", label: "Friends online" },
  { id: "achievements", label: "Recent achievements" },
  { id: "music", label: "Currently playing music" },
  { id: "recommendations", label: "Play next" },
  { id: "screenshots", label: "Recent screenshots" },
  { id: "downloads", label: "Downloads" },
  { id: "controller", label: "Controller" },
  { id: "system", label: "System" },
];

export type ShortcutId =
  | "home"
  | "switcher"
  | "notifications"
  | "friends"
  | "downloads"
  | "music"
  | "audio"
  | "controller"
  | "profile"
  | "quick"
  | "power";

export const ALL_SHORTCUTS: { id: ShortcutId; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "switcher", label: "Switcher" },
  { id: "notifications", label: "Notifications" },
  { id: "friends", label: "Friends" },
  { id: "downloads", label: "Downloads" },
  { id: "music", label: "Music" },
  { id: "audio", label: "Sound" },
  { id: "controller", label: "Controller" },
  { id: "profile", label: "Profile" },
  { id: "quick", label: "Quick settings" },
  { id: "power", label: "Power" },
];

export type ConsoleSettings = {
  startInConsole: boolean;
  fullscreenOnStartup: boolean;
  hideCursor: boolean;
  reduceAnimations: boolean;
  musicEnabled: boolean;
  musicVolume: number; // 0..1
  /** Find and play each game's theme automatically when no soundtrack was set by hand. */
  autoSoundtracks: boolean;
  ambienceEnabled: boolean;
  ambienceVolume: number;
  ambienceTheme: "dusk" | "aurora" | "orbit" | "random" | "custom";
  ambienceFile?: string;
  sfxEnabled: boolean;
  sfxVolume: number; // 0..1
  dynamicBackgrounds: boolean;
  uiScale: number; // 0.8..1.3
  minimizeOnLaunch: boolean;
  startupSequence: boolean;
  /** Maximum live games; reaching it blocks new launches, never closes games. */
  sessionLimit: number;
  glyphs: "auto" | "playstation" | "xbox";
  /** Keyboard key that opens the Control Centre (system Home buttons can't be captured). */
  controlCentreKey: string;
  /** Global shortcut that brings Console Mode back while a game is running (desktop app). */
  overlayShortcut: string;
  hiddenWidgets: WidgetId[];
  widgetOrder: WidgetId[];
  hiddenShortcuts: ShortcutId[];
};

export const DEFAULT_SETTINGS: ConsoleSettings = {
  startInConsole: false,
  fullscreenOnStartup: true,
  hideCursor: true,
  reduceAnimations: false,
  musicEnabled: true,
  musicVolume: 0.5,
  autoSoundtracks: true,
  ambienceEnabled: true,
  ambienceVolume: 0.35,
  ambienceTheme: "dusk",
  sfxEnabled: true,
  sfxVolume: 0.5,
  dynamicBackgrounds: true,
  uiScale: 1,
  minimizeOnLaunch: false,
  startupSequence: true,
  sessionLimit: 3,
  glyphs: "auto",
  controlCentreKey: "F1",
  overlayShortcut: "Control+Shift+H",
  hiddenWidgets: [],
  widgetOrder: ALL_WIDGETS.map((w) => w.id),
  hiddenShortcuts: [],
};

const KEY = "rubix:console-settings";
const INTERFACE_KEY = "rubix:interface";

const read = (): ConsoleSettings => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    const merged = { ...DEFAULT_SETTINGS, ...raw } as ConsoleSettings;
    merged.sessionLimit = Number.isInteger(merged.sessionLimit) ? Math.max(1, Math.min(8, merged.sessionLimit)) : 3;
    // Keep widgets added in later versions reachable.
    const missing = DEFAULT_SETTINGS.widgetOrder.filter((w) => !merged.widgetOrder.includes(w));
    merged.widgetOrder = [...merged.widgetOrder, ...missing];
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
};

let current = read();
const listeners = new Set<() => void>();

export const getSettings = () => current;

export const updateSettings = (patch: Partial<ConsoleSettings>) => {
  const next = { ...current, ...patch };
  try { writeLocalJson(KEY, next); }
  catch { toast.error("Settings could not be saved. Check available storage."); return; }
  current = next;
  listeners.forEach((l) => l());
};

export const resetSettings = () => updateSettings({ ...DEFAULT_SETTINGS });

export const subscribeSettings = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useConsoleSettings = () => useSyncExternalStore(subscribeSettings, getSettings, getSettings);

export type InterfaceMode = "desktop" | "console";

export const getPreferredInterface = (): InterfaceMode => {
  try {
    return localStorage.getItem(INTERFACE_KEY) === "console" ? "console" : "desktop";
  } catch {
    return "desktop";
  }
};

export const setPreferredInterface = (mode: InterfaceMode) => {
  try {
    localStorage.setItem(INTERFACE_KEY, mode);
  } catch {
    /* ignore */
  }
};

/** Console Mode opens on app start when it was the last interface used or the user asked for it. */
export const shouldStartInConsole = () => getPreferredInterface() === "console" || current.startInConsole;
