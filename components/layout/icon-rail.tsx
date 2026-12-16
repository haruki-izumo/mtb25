"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  PRIMARY_NAV,
  SECONDARY_NAV,
  SETTINGS_NAV,
  type NavItem,
} from "@/lib/nav";

type AppRole = "ADMIN" | "MEMBER" | "INTERVIEWER";

function RailButton({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  const content = (
    <span
      className={cn(
        "relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[10px] font-medium transition-colors md:py-2",
        active
          ? "bg-white text-slate-900 shadow-sm"
          : "text-slate-500 hover:bg-white/70 hover:text-slate-800",
        item.disabled && "pointer-events-none opacity-40",
      )}
    >
      <Icon className="size-5" strokeWidth={1.75} />
      <span className="whitespace-nowrap leading-none">{item.label}</span>
      {item.badge ? (
        <span className="absolute top-1 right-1 rounded-full bg-red-500 px-1 text-[9px] font-semibold text-white">
          {item.badge}
        </span>
      ) : null}
    </span>
  );

  if (item.disabled) {
    return <div className="w-16 shrink-0 px-1 md:w-full md:px-2">{content}</div>;
  }

  return (
    <Link href={item.href} className="w-16 shrink-0 px-1 md:w-full md:px-2">
      {content}
    </Link>
  );
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function IconRail({ role }: { role: AppRole }) {
  const pathname = usePathname();
  const isInterviewer = role === "INTERVIEWER";
  const primaryNav = isInterviewer
    ? PRIMARY_NAV.filter((item) => item.href !== "/projects")
    : PRIMARY_NAV;
  const secondaryNav = isInterviewer
    ? SECONDARY_NAV.filter((item) => item.href !== "/team" && item.href !== "/chat")
    : SECONDARY_NAV;

  return (
    <aside className="fixed inset-x-0 bottom-0 z-40 flex h-16 flex-row items-center border-t border-slate-200 bg-slate-100 px-1 pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:inset-y-0 md:left-0 md:h-auto md:w-20 md:flex-col md:items-stretch md:border-t-0 md:px-0 md:py-3 md:pb-3">
      <nav className="flex min-w-0 flex-1 flex-row items-center gap-0.5 overflow-x-auto md:flex-col md:overflow-x-visible md:overflow-y-auto">
        {primaryNav.map((item) => (
          <RailButton
            key={item.href}
            item={item}
            active={isActive(pathname, item.href)}
          />
        ))}

        <div className="mx-1 h-8 w-px shrink-0 bg-slate-300 md:mx-0 md:my-2 md:h-px md:w-10" />

        {secondaryNav.map((item) => (
          <RailButton
            key={item.href}
            item={item}
            active={isActive(pathname, item.href)}
          />
        ))}
      </nav>

      <div className="shrink-0 border-l border-slate-200 md:mt-auto md:border-l-0 md:pt-2">
        <RailButton
          item={SETTINGS_NAV}
          active={isActive(pathname, SETTINGS_NAV.href)}
        />
      </div>
    </aside>
  );
}
