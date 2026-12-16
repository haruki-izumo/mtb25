import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { MemberChat } from "@/components/chat/member-chat";
import { requireRenderSession } from "@/lib/auth-helpers";
import { canUseMemberChat, getChatInbox } from "@/lib/member-chat";

export default async function MemberChatPage() {
  const { user } = await requireRenderSession();
  if (!canUseMemberChat(user.role)) notFound();
  const inbox = await getChatInbox(user.id);
  const peers = inbox.map((peer) => ({ ...peer, latestAt: peer.latestAt?.toISOString() ?? null }));

  return (
    <AppShell>
      <MemberChat viewerId={user.id} peers={peers} />
    </AppShell>
  );
}
