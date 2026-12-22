export function safeLoginCallback(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") ||
    Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return "/";
  try {
    const origin = "https://mtb.invalid";
    const target = new URL(value, origin);
    return target.origin === origin && !target.pathname.startsWith("//")
      ? target.pathname + target.search + target.hash : "/";
  } catch { return "/"; }
}
