import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Delete, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { FocusScope, Hints, NavButton, useAction } from "./Focus";
import { suitableArtwork, type ArtSlot } from "./artwork";
import { useMediaUrl } from "./data";

/** Image that walks a list of candidates and falls back to `children` when none load. */
export const Art = memo(function Art({
  sources,
  alt,
  className,
  children,
  eager,
  tile,
  slot,
  crop,
}: {
  sources: string[];
  alt: string;
  className?: string;
  children?: ReactNode;
  eager?: boolean;
  tile?: boolean;
  slot?: ArtSlot;
  crop?: { x?: number; y?: number };
}) {
  const [index, setIndex] = useState(0);
  const key = sources.join("|");
  useEffect(() => setIndex(0), [key]);
  const url = useMediaUrl(sources[index]);
  if (index >= sources.length) return <>{children}</>;
  if (!url) return null;
  return (
    <img
      src={url}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      className={className}
      style={tile ? { objectFit: "cover", objectPosition: `${Math.max(0, Math.min(100, crop?.x ?? 50))}% ${Math.max(0, Math.min(100, crop?.y ?? 50))}%` } : undefined}
      onLoad={(e) => {
        const img = e.currentTarget;
        if (tile && sources[index]?.startsWith("https://cdn.akamai.steamstatic.com/") && !suitableArtwork("cover", img.naturalWidth, img.naturalHeight)) { setIndex(i => i + 1); return; }
        if (tile && !suitableArtwork("cover", img.naturalWidth, img.naturalHeight)) img.style.objectFit = "contain"; // Existing manual artwork is never clipped or stretched.
        if (slot && sources[index]?.startsWith("https://cdn.akamai.steamstatic.com/") && !suitableArtwork(slot, img.naturalWidth, img.naturalHeight)) { setIndex(i => i + 1); return; }
      }}
      onError={() => setIndex((i) => i + 1)}
    />
  );
});

export const glass = "bg-foreground/[0.07] backdrop-blur-xl";

export const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h2 className="mb-3 text-sm font-medium uppercase tracking-[0.2em] text-foreground/55">{children}</h2>
);

const rowBase = "flex w-full items-center justify-between gap-6 rounded-lg px-5 py-4 text-left text-lg";

export const ToggleRow = ({
  label,
  hint,
  value,
  onChange,
  disabled,
  navDefault,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  navDefault?: boolean;
}) => (
  <NavButton
    role="switch"
    aria-checked={value}
    disabled={disabled}
    navDefault={navDefault}
    onClick={() => onChange(!value)}
    className={cn(rowBase, glass, "focus:bg-foreground/15")}
  >
    <span>
      <span className="block">{label}</span>
      {hint && <span className="mt-0.5 block text-sm text-foreground/55">{hint}</span>}
    </span>
    <span
      className={cn(
        "relative h-7 w-12 shrink-0 rounded-full transition-colors",
        value ? "bg-primary" : "bg-foreground/20",
      )}
    >
      <span
        className={cn(
          "absolute top-1 h-5 w-5 rounded-full bg-foreground transition-[left]",
          value ? "left-6" : "left-1",
        )}
      />
    </span>
  </NavButton>
);

export const StepperRow = ({
  label,
  hint,
  display,
  onStep,
  disabled,
}: {
  label: string;
  hint?: string;
  display: string;
  onStep: (direction: 1 | -1) => void;
  disabled?: boolean;
}) => (
  <div className={cn(rowBase, glass)} data-nav-row="">
    <span>
      <span className="block">{label}</span>
      {hint && <span className="mt-0.5 block text-sm text-foreground/55">{hint}</span>}
    </span>
    <span className="flex shrink-0 items-center gap-4">
      <NavButton
        aria-label={`Decrease ${label}`}
        disabled={disabled}
        onClick={() => onStep(-1)}
        className="grid h-10 w-10 place-items-center rounded-full bg-foreground/10 focus:bg-foreground/25"
      >
        <Minus className="h-5 w-5" />
      </NavButton>
      <span className="w-20 text-center tabular-nums">{display}</span>
      <NavButton
        aria-label={`Increase ${label}`}
        disabled={disabled}
        onClick={() => onStep(1)}
        className="grid h-10 w-10 place-items-center rounded-full bg-foreground/10 focus:bg-foreground/25"
      >
        <Plus className="h-5 w-5" />
      </NavButton>
    </span>
  </div>
);

export const ActionRow = ({
  label,
  hint,
  value,
  onClick,
  disabled,
  danger,
  navDefault,
}: {
  label: string;
  hint?: string;
  value?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  navDefault?: boolean;
}) => (
  <NavButton
    onClick={onClick}
    disabled={disabled}
    navDefault={navDefault}
    className={cn(rowBase, glass, "focus:bg-foreground/15", danger && "text-destructive")}
  >
    <span>
      <span className="block">{label}</span>
      {hint && <span className="mt-0.5 block text-sm text-foreground/55">{hint}</span>}
    </span>
    {value !== undefined && <span className="shrink-0 text-foreground/70">{value}</span>}
  </NavButton>
);

export const InfoRow = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className={cn(rowBase, "bg-foreground/[0.04] text-foreground/80")}>
    <span>{label}</span>
    <span className="text-right text-foreground/60">{value}</span>
  </div>
);

/** Shown wherever a feature needs something this environment can't provide. */
export const Unavailable = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-foreground/15 px-5 py-4 text-base text-foreground/60">{children}</p>
);

// ---------------------------------------------------------- on-screen keyboard

const ROWS = ["1234567890", "qwertyuiop", "asdfghjkl-", "zxcvbnm.:/"];

/** Text entry that works from a controller; a physical keyboard types straight into the field. */
export const TextPrompt = ({
  title,
  initial,
  placeholder,
  onSubmit,
  onClose,
  live,
}: {
  title: string;
  initial: string;
  placeholder?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
  /** Report every change (used by Search). */
  live?: (value: string) => void;
}) => {
  const [value, setValue] = useState(initial);
  const [caps, setCaps] = useState(false);
  const set = (v: string) => {
    setValue(v);
    live?.(v);
  };
  return (
    <div className="fixed inset-0 z-[70] grid place-items-end bg-background/70 backdrop-blur-md">
      <FocusScope onBack={onClose} className="w-full bg-background/90 px-[8vw] pb-10 pt-8">
        <KeyboardBody
          title={title}
          value={value}
          set={set}
          caps={caps}
          setCaps={setCaps}
          placeholder={placeholder}
          onSubmit={() => onSubmit(value.trim())}
        />
      </FocusScope>
    </div>
  );
};

const KeyboardBody = ({
  title,
  value,
  set,
  caps,
  setCaps,
  placeholder,
  onSubmit,
}: {
  title: string;
  value: string;
  set: (v: string) => void;
  caps: boolean;
  setCaps: (v: boolean) => void;
  placeholder?: string;
  onSubmit: () => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  // Typing on a real keyboard always goes into the field, wherever focus is.
  const latest = useRef({ value, set });
  latest.current = { value, set };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target === inputRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const printable = e.key.length === 1;
      if (!printable && e.key !== "Backspace") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const { value: v, set: apply } = latest.current;
      apply(printable ? v + e.key : v.slice(0, -1));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  useAction("square", () => set(value.slice(0, -1)));
  useAction("triangle", () => set(value + " "));
  useAction("options", onSubmit);
  const key = "h-12 min-w-12 rounded-md bg-foreground/10 px-3 text-xl focus:bg-foreground focus:text-background";
  return (
    <div className="mx-auto max-w-4xl">
      <p className="mb-2 text-sm uppercase tracking-[0.2em] text-foreground/55">{title}</p>
      <input
        ref={inputRef}
        value={value}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSubmit()}
        className="mb-6 w-full border-b-2 border-foreground/40 bg-transparent pb-2 text-3xl outline-none placeholder:text-foreground/30 focus:border-primary"
      />
      <div className="space-y-2">
        {ROWS.map((row, r) => (
          <div key={row} className="flex justify-center gap-2">
            {row.split("").map((ch, i) => {
              const out = caps ? ch.toUpperCase() : ch;
              return (
                <NavButton key={ch} navDefault={r === 1 && i === 0} className={key} onClick={() => set(value + out)}>
                  {out}
                </NavButton>
              );
            })}
          </div>
        ))}
        <div className="flex justify-center gap-2">
          <NavButton className={cn(key, caps && "bg-primary")} onClick={() => setCaps(!caps)}>
            Caps
          </NavButton>
          <NavButton className={cn(key, "w-64")} onClick={() => set(value + " ")}>
            Space
          </NavButton>
          <NavButton className={key} aria-label="Delete" onClick={() => set(value.slice(0, -1))}>
            <Delete className="h-5 w-5" />
          </NavButton>
          <NavButton className={key} onClick={() => set("")}>
            Clear
          </NavButton>
          <NavButton className={cn(key, "bg-primary")} onClick={onSubmit}>
            <Check className="mr-1 inline h-5 w-5" /> Done
          </NavButton>
        </div>
      </div>
      <Hints
        className="mt-6 justify-center"
        items={[
          { action: "square", label: "Delete" },
          { action: "triangle", label: "Space" },
          { action: "options", label: "Done" },
          { action: "back", label: "Cancel" },
        ]}
      />
    </div>
  );
};

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; icon?: ReactNode; hint?: string };

/** Console options menu: slides in beside the selection and owns focus until dismissed. */
export const ContextMenu = ({
  title,
  subtitle,
  items,
  onClose,
}: {
  title: string;
  subtitle?: string;
  items: MenuItem[];
  onClose: () => void;
}) => (
  <div className="console-fade-in-fast fixed inset-0 z-[65] bg-gradient-to-r from-background/85 via-background/45 to-background/20" onClick={onClose}>
    <FocusScope
      onBack={onClose}
      role="menu"
      aria-label={title}
      className="console-pop absolute bottom-[9vh] left-[5vw] w-[24rem] rounded-2xl bg-background/80 p-3 shadow-[0_1.5rem_4rem_hsl(var(--background)/0.7)] ring-1 ring-foreground/10 backdrop-blur-2xl"
    >
      <div className="px-4 pb-3 pt-2">
        <p className="truncate text-xl font-medium">{title}</p>
        {subtitle && <p className="mt-0.5 truncate text-sm text-foreground/55">{subtitle}</p>}
      </div>
      <div className="mb-2 h-px bg-foreground/10" />
      {items.map((item, i) => (
        <NavButton
          key={item.label}
          role="menuitem"
          navDefault={i === 0}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            item.onSelect();
          }}
          className={cn(
            "group flex w-full items-center gap-4 rounded-xl px-4 py-3 text-left text-lg focus:bg-foreground focus:text-background focus:shadow-none",
            item.danger && "text-destructive",
          )}
        >
          {item.icon && <span className="grid h-6 w-6 shrink-0 place-items-center opacity-80 [&>svg]:h-5 [&>svg]:w-5">{item.icon}</span>}
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.hint && <span className="shrink-0 text-sm opacity-60">{item.hint}</span>}
        </NavButton>
      ))}
      <Hints className="mt-2 border-t border-foreground/10 px-4 pb-1 pt-3" items={[{ action: "confirm", label: "Select" }, { action: "back", label: "Close" }]} />
    </FocusScope>
  </div>
);
