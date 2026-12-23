"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchSelectItem = {
  value: string;
  label: string;
  /** Shown before the label, e.g. a flag. */
  icon?: ReactNode;
  /** Shown right-aligned in a muted style, e.g. a code or UTC offset. */
  meta?: string;
  /** Extra text matched by the search but not shown. */
  keywords?: string;
};

function normalize(text: string) {
  return text.toLowerCase().replace(/[_/]+/g, " ");
}

/** A dropdown button whose list opens with a search field on top. */
export function SearchSelect({
  value,
  onChange,
  items,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  items: readonly SearchSelectItem[];
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = items.find((item) => item.value === value);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return [...items];
    return items.filter((item) =>
      normalize(
        `${item.label} ${item.value} ${item.meta ?? ""} ${item.keywords ?? ""}`,
      ).includes(q),
    );
  }, [items, query]);

  function close() {
    setOpen(false);
    setQuery("");
  }

  function pick(next: string) {
    onChange(next);
    close();
  }

  function updateCoords() {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    setCoords({
      top: rect.bottom + 4,
      left: rect.left,
      width: rect.width,
    });
  }

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
    inputRef.current?.focus();
  }, [open]);

  // Bring the current choice into view when the list opens.
  useLayoutEffect(() => {
    if (!open || !coords) return;
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
    // Only on open: later coords updates come from scrolling/resizing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, coords !== null]);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      close();
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        close();
        buttonRef.current?.focus();
      }
    }

    function onReposition() {
      updateCoords();
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open]);

  const panel =
    open && coords
      ? createPortal(
          <div
            ref={panelRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="z-[100] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
          >
            <div className="border-b border-slate-100 p-2">
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Enter takes the first match, so the form isn't submitted.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (filtered[0]) pick(filtered[0].value);
                  }
                }}
                placeholder={searchPlaceholder}
                aria-autocomplete="list"
                aria-controls={listId}
                className="h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-slate-300"
              />
            </div>
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              className="max-h-48 overflow-y-auto py-1"
            >
              {filtered.length === 0 ? (
                <li className="px-3 py-2 text-sm text-slate-500">No matches</li>
              ) : (
                filtered.map((item) => (
                  <li
                    key={item.value}
                    role="option"
                    aria-selected={item.value === value}
                  >
                    <button
                      type="button"
                      className={cn(
                        "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50",
                        item.value === value && "bg-blue-50 text-blue-700",
                      )}
                      onClick={() => pick(item.value)}
                    >
                      {item.icon != null && <span aria-hidden>{item.icon}</span>}
                      <span className="truncate">{item.label}</span>
                      {item.meta && (
                        <span className="ml-auto shrink-0 text-xs text-slate-400">
                          {item.meta}
                        </span>
                      )}
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          setOpen((prev) => !prev);
          setQuery("");
        }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 text-left text-sm"
      >
        <span className="truncate">
          {selected ? (
            <>
              {selected.icon != null && <>{selected.icon} </>}
              {selected.label}
            </>
          ) : (
            value || placeholder
          )}
        </span>
        <ChevronDown className="size-4 shrink-0 text-slate-400" />
      </button>
      {panel}
    </div>
  );
}
