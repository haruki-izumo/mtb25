/** Changing a filter resets the page; moving between pages preserves filters. */
export function applicationsHref(
  query: string,
  changes: Record<string, string | null>,
  keepPage = false,
) {
  const params = new URLSearchParams(query);
  if (!keepPage) params.delete("page");
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const next = params.toString();
  return next ? `/applications?${next}` : "/applications";
}
