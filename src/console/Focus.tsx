import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { focusFirst, onAction, popScope, pushScope, setScopeBack, usePad, type Action } from "./input";
import { useConsoleSettings } from "./settings";

const ScopeContext = createContext(0);

/**
 * A region that owns controller focus while it is the newest one mounted.
 * Closing it hands focus back to whatever was focused before it opened.
 */
export const FocusScope = ({
  children,
  onBack,
  className,
  autoFocus = true,
  ...props
}: {
  children: ReactNode;
  onBack?: () => void;
  className?: string;
  autoFocus?: boolean;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  role?: React.HTMLAttributes<HTMLDivElement>["role"];
  "aria-label"?: string;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [id, setId] = useState(0);
  const backRef = useRef(onBack);
  backRef.current = onBack;

  useEffect(() => {
    const scopeId = pushScope(ref.current!, () => backRef.current?.());
    setId(scopeId);
    let raf = 0;
    // Skip when the user already moved inside this scope before the first frame.
    if (autoFocus) {
      focusFirst(scopeId);
      // Content that renders a frame later (async data) still gets focus.
      raf = requestAnimationFrame(() => {
        if (!ref.current?.contains(document.activeElement)) focusFirst(scopeId);
      });
    }
    return () => {
      cancelAnimationFrame(raf);
      popScope(scopeId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (id) setScopeBack(id, onBack ? () => backRef.current?.() : undefined);
  }, [id, onBack]);

  return (
    <ScopeContext.Provider value={id}>
      <div ref={ref} className={className} {...props}>
        {children}
      </div>
    </ScopeContext.Provider>
  );
};

/** Handle a controller button while this component's scope is active. */
export const useAction = (action: Action, fn: () => void, enabled = true) => {
  const scope = useContext(ScopeContext);
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled || !scope) return;
    return onAction(scope, action, () => ref.current());
  }, [scope, action, enabled]);
};

/** Handle a controller button no matter which scope is active. */
export const useGlobalAction = (action: Action, fn: () => void) => {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => onAction(0, action, () => ref.current()), [action]);
};

const LABELS: Record<"playstation" | "xbox" | "keyboard", Record<Action, string>> = {
  playstation: { confirm: "✕", back: "○", triangle: "△", square: "□", l1: "L1", r1: "R1", options: "OPTIONS", home: "PS" },
  xbox: { confirm: "A", back: "B", triangle: "Y", square: "X", l1: "LB", r1: "RB", options: "MENU", home: "HOME" },
  keyboard: { confirm: "Enter", back: "Esc", triangle: "Y", square: "X", l1: "Q", r1: "E", options: "M", home: "F1" },
};

export const useGlyphLabel = () => {
  const pad = usePad();
  const settings = useConsoleSettings();
  return (action: Action) => {
    const usingPad = pad.connected && pad.lastInput === "pad";
    if (!usingPad && settings.glyphs === "auto") {
      return action === "home" ? settings.controlCentreKey : LABELS.keyboard[action];
    }
    const kind = settings.glyphs === "auto" ? pad.kind : settings.glyphs;
    return LABELS[kind][action];
  };
};

/** Button prompt that follows the connected controller (PlayStation, Xbox or keyboard). */
export const Glyph = ({ action, className }: { action: Action; className?: string }) => {
  const label = useGlyphLabel()(action);
  const round = label.length === 1;
  return (
    <span
      className={cn(
        "inline-grid h-[1.6em] place-items-center border border-foreground/50 text-[0.8em] font-semibold leading-none text-foreground/90",
        round ? "w-[1.6em] rounded-full" : "rounded-[0.4em] px-[0.5em]",
        className,
      )}
    >
      {label}
    </span>
  );
};

export const Hints = ({ items, className }: { items: { action: Action; label: string }[]; className?: string }) => (
  <div className={cn("flex items-center gap-6 text-sm text-foreground/70", className)}>
    {items.map((i) => (
      <span key={i.action + i.label} className="flex items-center gap-2">
        <Glyph action={i.action} />
        {i.label}
      </span>
    ))}
  </div>
);

/** Shared focus look: a bright ring, like a console cursor. */
export const focusRing =
  "outline-none transition-[box-shadow,transform,background-color,color,opacity] duration-150 focus:shadow-[0_0_0_0.2rem_hsl(var(--foreground)),0_0_2rem_hsl(var(--primary)/0.55)]";

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { navDefault?: boolean };

/** The standard focusable console button. */
export const NavButton = ({ className, navDefault, children, ...rest }: BtnProps) => (
  <button
    type="button"
    data-nav=""
    {...(navDefault ? { "data-nav-default": "" } : {})}
    className={cn(focusRing, "disabled:opacity-40", className)}
    {...rest}
  >
    {children}
  </button>
);
