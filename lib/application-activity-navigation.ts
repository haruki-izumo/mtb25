export function activityHref(input: { profileId?: string | null; date?: string | null; hour?: number | null; page?: number | null } = {}) {
  const query = new URLSearchParams();
  if (input.profileId) query.set("profileId", input.profileId);
  if (input.date) query.set("date", input.date);
  if (input.hour != null) query.set("hour", String(input.hour));
  if (input.page && input.page > 1) query.set("page", String(input.page));
  return "/applications/activity" + (query.size ? "?" + query.toString() : "");
}
