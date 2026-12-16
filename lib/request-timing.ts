type PageRoute = "/" | "/applications";
type Stage = "auth" | "data";
type Phase = <T>(stage: Stage, work: () => Promise<T>) => Promise<T>;

function duration(start: number) {
  return Math.round((performance.now() - start) * 10) / 10;
}

/** Only fixed labels and elapsed time. Never log query arguments or page data. */
export async function timePagePreparation<T>(
  route: PageRoute,
  work: (phase: Phase) => Promise<T>,
): Promise<T> {
  if (process.env.MTB25_PERF_LOG !== "1") {
    return work((_stage, run) => run());
  }

  const start = performance.now();
  const phases: Partial<Record<Stage, number>> = {};
  const phase: Phase = async (stage, run) => {
    const started = performance.now();
    try {
      return await run();
    } finally {
      phases[stage] = duration(started);
    }
  };

  let completed = false;
  try {
    const result = await work(phase);
    completed = true;
    return result;
  } finally {
    console.info(JSON.stringify({
      event: "mtb25.page_preparation",
      route,
      completed,
      authMs: phases.auth,
      dataMs: phases.data,
      elapsedMs: duration(start),
    }));
  }
}
