// Controller + keyboard input and spatial focus for Console Mode.
import { useSyncExternalStore } from "react";
import { getSettings } from "./settings";
import { playSfx, primeAudio } from "./sfx";

export type Dir = "up" | "down" | "left" | "right";
export type Action = "confirm" | "back" | "triangle" | "square" | "l1" | "r1" | "options" | "home";
export type PadKind = "playstation" | "xbox";

export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Picks the next focus target in a direction. Elements that overlap the current
 * one on the cross axis win over diagonal neighbours, so movement stays predictable.
 * Returns the index into `candidates`, or -1 when there is nothing that way.
 */
export const pickTarget = (from: Box, candidates: Box[], dir: Dir): number => {
  const horizontal = dir === "left" || dir === "right";
  const fc = { x: (from.left + from.right) / 2, y: (from.top + from.bottom) / 2 };
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((c, i) => {
    const cc = { x: (c.left + c.right) / 2, y: (c.top + c.bottom) / 2 };
    const ahead =
      dir === "right" ? cc.x - fc.x : dir === "left" ? fc.x - cc.x : dir === "down" ? cc.y - fc.y : fc.y - cc.y;
    if (ahead <= 1) return;
    // It must lie wholly past our centre line — a wide row we sit inside is not "to the left".
    const past =
      dir === "right" ? c.left >= fc.x : dir === "left" ? c.right <= fc.x : dir === "down" ? c.top >= fc.y : c.bottom <= fc.y;
    if (!past) return;
    // Distance between the facing edges, never negative.
    const gap = Math.max(
      0,
      dir === "right" ? c.left - from.right : dir === "left" ? from.left - c.right : dir === "down" ? c.top - from.bottom : from.top - c.bottom,
    );
    const overlap = horizontal
      ? Math.min(from.bottom, c.bottom) - Math.max(from.top, c.top)
      : Math.min(from.right, c.right) - Math.max(from.left, c.left);
    const off = overlap > 0 ? 0 : horizontal ? Math.abs(cc.y - fc.y) : Math.abs(cc.x - fc.x);
    const score = gap + off * 3 + ahead * 0.05;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
};

// ---------------------------------------------------------------- focus scopes

type Scope = { id: number; el: HTMLElement; onBack?: () => void; restore: HTMLElement | null };
const scopes: Scope[] = [];
let scopeSeq = 0;

export const topScopeId = () => scopes[scopes.length - 1]?.id ?? 0;

const navigable = (el: HTMLElement) => {
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-hidden") === "true") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

const scopeItems = (scope: Scope) =>
  Array.from(scope.el.querySelectorAll<HTMLElement>("[data-nav]")).filter(navigable);

export const focusEl = (el: HTMLElement | null | undefined) => {
  if (!el) return;
  el.focus({ preventScroll: true });
  if (!el.closest("[data-nav-noscroll]")) {
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: getSettings().reduceAnimations ? "auto" : "smooth" });
  }
  const row = el.closest<HTMLElement>("[data-nav-row]");
  if (row) rowMemory.set(row, el);
};

const rowMemory = new WeakMap<HTMLElement, HTMLElement>();

export const focusFirst = (scopeId?: number) => {
  const scope = scopeId ? scopes.find((s) => s.id === scopeId) : scopes[scopes.length - 1];
  if (!scope) return;
  const items = scopeItems(scope);
  focusEl(items.find((i) => i.hasAttribute("data-nav-default")) ?? items[0]);
};

export const pushScope = (el: HTMLElement, onBack?: () => void): number => {
  const id = ++scopeSeq;
  scopes.push({ id, el, onBack, restore: document.activeElement as HTMLElement | null });
  notifyScope();
  return id;
};

export const setScopeBack = (id: number, onBack?: () => void) => {
  const s = scopes.find((x) => x.id === id);
  if (s) s.onBack = onBack;
};

export const popScope = (id: number) => {
  const idx = scopes.findIndex((s) => s.id === id);
  if (idx === -1) return;
  const [scope] = scopes.splice(idx, 1);
  notifyScope();
  // Give focus back to whatever opened this overlay, if it was the top one.
  if (idx === scopes.length) {
    const target = scope.restore;
    if (target && target.isConnected && navigable(target)) focusEl(target);
    else requestAnimationFrame(() => focusFirst());
  }
};

const scopeListeners = new Set<() => void>();
const notifyScope = () => scopeListeners.forEach((l) => l());
export const useTopScopeId = () =>
  useSyncExternalStore(
    (l) => {
      scopeListeners.add(l);
      return () => scopeListeners.delete(l);
    },
    topScopeId,
    topScopeId,
  );

export const move = (dir: Dir): boolean => {
  const scope = scopes[scopes.length - 1];
  if (!scope) return false;
  const items = scopeItems(scope);
  if (items.length === 0) return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || !scope.el.contains(active) || !active.hasAttribute("data-nav")) {
    focusFirst();
    return true;
  }
  const row = active.closest<HTMLElement>("[data-nav-row]");
  const horizontal = dir === "left" || dir === "right";
  // Inside a row, left/right stays in it until its edge; up/down always leaves it.
  const others = items.filter((i) => i !== active);
  const from = active.getBoundingClientRect();
  const pick = (list: HTMLElement[]) => pickTarget(from, list.map((p) => p.getBoundingClientRect()), dir);
  let pool = row ? others.filter((i) => (i.closest("[data-nav-row]") === row) === horizontal) : others;
  let idx = pick(pool);
  if (idx === -1 && row && horizontal) {
    pool = others.filter((i) => i.closest("[data-nav-row]") !== row);
    idx = pick(pool);
  }
  if (idx === -1) return false;
  let target = pool[idx];
  const targetRow = target.closest<HTMLElement>("[data-nav-row]");
  if (targetRow && targetRow !== row) {
    const remembered = rowMemory.get(targetRow);
    if (remembered && remembered.isConnected && navigable(remembered)) target = remembered;
  }
  // Entering a list such as the settings categories lands on its current item, not the nearest one.
  const group = target.closest<HTMLElement>("[data-nav-group]");
  if (group && group !== active.closest("[data-nav-group]")) {
    const currentItem = group.querySelector<HTMLElement>('[data-nav][aria-current="true"]');
    if (currentItem && navigable(currentItem)) target = currentItem;
  }
  focusEl(target);
  playSfx("move");
  return true;
};

// ------------------------------------------------------------- action handlers

type Handler = { scope: number; action: Action; fn: () => void };
const handlers: Handler[] = [];

/** Registers a button handler that only fires while its focus scope is on top (scope 0 = always). */
export const onAction = (scope: number, action: Action, fn: () => void) => {
  const h: Handler = { scope, action, fn };
  handlers.push(h);
  return () => {
    const i = handlers.indexOf(h);
    if (i !== -1) handlers.splice(i, 1);
  };
};

export const fire = (action: Action) => {
  primeAudio();
  inputListeners.forEach((l) => l());
  if (action === "confirm") {
    const el = document.activeElement as HTMLElement | null;
    const scope = scopes[scopes.length - 1];
    // Never press something sitting underneath the active overlay.
    if (el && el !== document.body && (!scope || scope.el.contains(el))) {
      playSfx("confirm");
      el.click();
    }
    return;
  }
  const top = topScopeId();
  // Newest handler first, so an inner screen overrides its parent.
  for (let i = handlers.length - 1; i >= 0; i--) {
    const h = handlers[i];
    if (h.action === action && (h.scope === top || h.scope === 0)) {
      h.fn();
      return;
    }
  }
  if (action === "back") {
    const scope = scopes[scopes.length - 1];
    if (scope?.onBack) {
      playSfx("back");
      scope.onBack();
    }
  }
};

// ------------------------------------------------------------------- gamepads

export type PadState = { connected: boolean; kind: PadKind; name: string; lastInput: "pad" | "keyboard" | "mouse" };
let padState: PadState = { connected: false, kind: "xbox", name: "", lastInput: "keyboard" };
const padListeners = new Set<() => void>();
const inputListeners = new Set<() => void>();

const setPad = (patch: Partial<PadState>) => {
  const next = { ...padState, ...patch };
  if (
    next.connected === padState.connected &&
    next.kind === padState.kind &&
    next.name === padState.name &&
    next.lastInput === padState.lastInput
  )
    return;
  padState = next;
  padListeners.forEach((l) => l());
};

export const usePad = () =>
  useSyncExternalStore(
    (l) => {
      padListeners.add(l);
      return () => padListeners.delete(l);
    },
    () => padState,
    () => padState,
  );

/** Fires on every controller/keyboard action — used to unlock audio and skip the intro. */
export const onAnyInput = (l: () => void) => {
  inputListeners.add(l);
  return () => inputListeners.delete(l);
};

export const padKindFromId = (id: string): PadKind =>
  /054c|dualsense|dualshock|playstation|wireless controller/i.test(id) ? "playstation" : "xbox";

const DEADZONE = 0.5;
const RELEASE = 0.35; // hysteresis so a stick resting near the edge doesn't chatter
const REPEAT_DELAY = 380;
const REPEAT_RATE = 110;

const BUTTONS: Record<number, Action> = {
  0: "confirm",
  1: "back",
  2: "square",
  3: "triangle",
  4: "l1",
  5: "r1",
  9: "options",
  16: "home",
};

export const KEY_ACTIONS: Record<string, Action> = {
  y: "triangle",
  x: "square",
  q: "l1",
  e: "r1",
  m: "options",
};

const isTextInput = (el: EventTarget | null) =>
  el instanceof HTMLInputElement
    ? !["range", "checkbox", "button", "file", "color"].includes(el.type)
    : el instanceof HTMLTextAreaElement;

/** Starts polling and keyboard listening. Returns a stop function. */
export const startInput = () => {
  const dirState: Record<Dir, { held: boolean; nextAt: number }> = {
    up: { held: false, nextAt: 0 },
    down: { held: false, nextAt: 0 },
    left: { held: false, nextAt: 0 },
    right: { held: false, nextAt: 0 },
  };
  const prev: boolean[] = [];
  let raf = 0;
  let stopped = false;

  const dir = (d: Dir, pressed: boolean, now: number) => {
    const s = dirState[d];
    if (!pressed) {
      s.held = false;
      return;
    }
    if (!s.held) {
      s.held = true;
      s.nextAt = now + REPEAT_DELAY;
    } else if (now >= s.nextAt) s.nextAt = now + REPEAT_RATE;
    else return;
    setPad({ lastInput: "pad" });
    primeAudio();
    inputListeners.forEach((l) => l());
    move(d);
  };

  const loop = () => {
    if (stopped) return;
    const pads = Array.from(navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
    const pad = pads[0];
    if (!pad) setPad({ connected: false, name: "" });
    else {
      setPad({ connected: true, name: pad.id.replace(/\s*\(.*\)\s*$/, ""), kind: padKindFromId(pad.id) });
      if (document.hasFocus()) {
        const now = performance.now();
        const x = pad.axes[0] ?? 0;
        const y = pad.axes[1] ?? 0;
        const axis = (v: number, held: boolean) => v > (held ? RELEASE : DEADZONE);
        dir("up", !!pad.buttons[12]?.pressed || axis(-y, dirState.up.held), now);
        dir("down", !!pad.buttons[13]?.pressed || axis(y, dirState.down.held), now);
        dir("left", !!pad.buttons[14]?.pressed || axis(-x, dirState.left.held), now);
        dir("right", !!pad.buttons[15]?.pressed || axis(x, dirState.right.held), now);
        pad.buttons.forEach((b, i) => {
          const was = prev[i] === true;
          prev[i] = b.pressed;
          if (b.pressed && !was && BUTTONS[i]) {
            setPad({ lastInput: "pad" });
            fire(BUTTONS[i]);
          }
        });
      }
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = isTextInput(e.target);
    const arrows: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const d = arrows[e.key];
    setPad({ lastInput: "keyboard" });
    if (d) {
      const range = e.target instanceof HTMLInputElement && e.target.type === "range";
      if ((typing || range) && (d === "left" || d === "right")) return;
      e.preventDefault();
      primeAudio();
      inputListeners.forEach((l) => l());
      move(d);
      return;
    }
    if (e.key === getSettings().controlCentreKey) {
      e.preventDefault();
      fire("home");
      return;
    }
    if (e.key === "Escape" || (e.key === "Backspace" && !typing)) {
      e.preventDefault();
      fire("back");
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      // Buttons click themselves on Enter/Space; just make the sound.
      primeAudio();
      inputListeners.forEach((l) => l());
      if (!typing) playSfx("confirm");
      return;
    }
    if (typing || e.repeat) return;
    const a = KEY_ACTIONS[e.key.toLowerCase()];
    if (a) {
      e.preventDefault();
      fire(a);
    }
  };
  const onMouse = () => setPad({ lastInput: "mouse" });
  const onPointer = () => {
    primeAudio();
    inputListeners.forEach((l) => l());
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("mousemove", onMouse);
  window.addEventListener("pointerdown", onPointer);

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("mousemove", onMouse);
    window.removeEventListener("pointerdown", onPointer);
  };
};
