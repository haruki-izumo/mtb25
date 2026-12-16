import type { ReactNode } from "react";
import { IconRail } from "@/components/layout/icon-rail";
import { ResponsiveSidebar } from "@/components/layout/responsive-sidebar";
import { requireRenderSession } from "@/lib/auth-helpers";

export async function AppShell({
  sidebar,
  children,
}: {
  sidebar?: ReactNode;
  children: ReactNode;
}) {
  const session = await requireRenderSession();
  return (
    <div className="min-h-screen overflow-x-clip bg-slate-100">
      <IconRail role={session.user.role} />
      <div className="pb-16 md:pb-0 md:pl-20">
        <div className="flex min-h-screen flex-col lg:flex-row">
          {sidebar ? <ResponsiveSidebar>{sidebar}</ResponsiveSidebar> : null}
          <main className="min-w-0 flex-1 p-3 sm:p-5 md:p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}
