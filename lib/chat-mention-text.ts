export type MentionMember = { id: string; name: string };
const token = /@\[([^\[\]\r\n]{1,80})\]/gu;
const normalize = (name: string) => name.normalize("NFC").trim().toLowerCase();

export function uniqueMentionMembers(members: MentionMember[]) {
  const counts = new Map<string, number>();
  for (const { name } of members) counts.set(normalize(name), (counts.get(normalize(name)) ?? 0) + 1);
  return members.filter(({ name }) => name.trim().length && name.trim().length <= 80 && !/[\[\]\r\n]/u.test(name) && counts.get(normalize(name)) === 1);
}

export function resolveMentionIds(body: string, senderId: string, members: MentionMember[]) {
  const idsByName = new Map(uniqueMentionMembers(members).map(({ id, name }) => [normalize(name), id]));
  const ids = new Set<string>();
  for (const match of body.matchAll(token)) {
    const id = idsByName.get(normalize(match[1]));
    if (id && id !== senderId) ids.add(id);
    if (ids.size >= 20) break;
  }
  return [...ids];
}

export function displayGroupMentions(body: string) {
  return body.replace(token, "@$1");
}
