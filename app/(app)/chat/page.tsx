import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { MemberChat } from "@/components/chat/member-chat";
import { requireRenderSession } from "@/lib/auth-helpers";
import { canUseMemberChat, getChatInbox } from "@/lib/member-chat";
import { getGroupChatInbox } from "@/lib/group-chat";

export default async function MemberChatPage() {
  const { user } = await requireRenderSession();
  if (!canUseMemberChat(user.role)) notFound();
  const [inbox, groupInbox] = await Promise.all([getChatInbox(user.id), getGroupChatInbox(user.id)]);
  const groups = groupInbox.map((entry) => ({ ...entry, latestAt: entry.latestAt?.toISOString() ?? null }));
  const peers = inbox.map((peer) => ({ ...peer, latestAt: peer.latestAt?.toISOString() ?? null }));

  return (
    <AppShell>
      <MemberChat viewerId={user.id} peers={peers} groups={groups} />
    </AppShell>
  );
}
