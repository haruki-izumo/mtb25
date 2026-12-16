import type { Instrumentation } from "next";

/** Only framework-caught errors; not a count of all HTTP failures. */
export const onRequestError: Instrumentation.onRequestError = (
  _error,
  request,
  context,
) => {
  if (process.env.MTB25_PERF_LOG !== "1") return;

  // routePath is the framework's route template, not request.path.
  const template = context.routePath;
  const route = /^\/[a-zA-Z0-9_./()[\]-]{0,160}$/.test(template) ? template : "unknown";
  const method = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
    .includes(request.method) ? request.method : "other";

  console.warn(JSON.stringify({
    event: "mtb25.request_error",
    route,
    method,
    phase: context.routeType,
  }));
};
