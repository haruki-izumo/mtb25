"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Desktop (lg+): sticky full-height column on the left.
 * Mobile / tablet: collapsible panel stacked above the page content.
 * Children are rendered once; only visibility changes, so their state is kept.
 */
export function ResponsiveSidebar({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <aside className="shrink-0 border-b border-slate-200 bg-slate-50/80 lg:sticky lg:top-0 lg:h-screen lg:w-[280px] lg:overflow-y-auto lg:border-r lg:border-b-0 lg:p-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-slate-700 lg:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <PanelLeft className="size-4" />
          {open ? "Hide sidebar" : "Show sidebar"}
        </span>
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </button>
      <div
        className={cn(
          "max-h-[60vh] overflow-y-auto px-4 pb-4 lg:block lg:max-h-none lg:overflow-visible lg:p-0",
          open ? "block" : "hidden",
        )}
      >
        {children}
      </div>
    </aside>
  );
}
