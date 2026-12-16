import type { ReactNode } from "react";
import { requireRenderSession } from "@/lib/auth-helpers";

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireRenderSession();
  return children;
}
