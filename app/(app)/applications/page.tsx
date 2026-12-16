import { Suspense } from "react";
import { AppShell } from "@/components/layout/app-shell";
import {
  ApplicationsSidebar,
  ApplicationsView,
} from "@/components/applications/applications-view";
import { requireRenderSession } from "@/lib/auth-helpers";
import { timePagePreparation } from "@/lib/request-timing";
import {
  getApplicationsPageData,
  parseApplicationDateRange,
  parseApplicationPage,
} from "@/lib/applications-data";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { session, data } = await timePagePreparation("/applications", async (phase) => {
    const [session, sp] = await Promise.all([
      phase("auth", requireRenderSession),
      searchParams,
    ]);
    const data = await phase("data", () => getApplicationsPageData({
      userId: session.user.id,
      role: session.user.role,
      timeZone: session.user.timezone,
      profileId: first(sp.profileId),
      q: first(sp.q),
      range: parseApplicationDateRange(first(sp.range)),
      from: first(sp.from),
      to: first(sp.to),
      page: parseApplicationPage(first(sp.page)),
    }));
    return { session, data };
  });

  return (
    <AppShell
      sidebar={
        <Suspense fallback={null}>
          <ApplicationsSidebar
            profiles={data.profiles}
            selectedId={data.profileId}
          />
        </Suspense>
      }
    >
      <Suspense
        fallback={
          <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
        }
      >
        <ApplicationsView
          applications={data.applications}
          totalCount={data.totalCount}
          page={data.page}
          pageCount={data.pageCount}
          firstRow={data.firstRow}
          timeZone={data.timeZone}
          profileId={data.profileId}
          readOnly={session.user.role === "INTERVIEWER"}
        />
      </Suspense>
    </AppShell>
  );
}
