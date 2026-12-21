"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function FirstJobFeedRefresh() {
  const router = useRouter();
  useEffect(() => {
    // Let the first import finish asynchronously without asking the visitor to
    // reload. Stop after four reads; successful imports unmount this component.
    const timers = [3000, 7000, 12000, 18000].map((delay) =>
      window.setTimeout(() => router.refresh(), delay));
    return () => timers.forEach(window.clearTimeout);
  }, [router]);
  return null;
}
