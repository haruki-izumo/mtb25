import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { MemberChat } from "@/components/chat/member-chat";
import { requireRenderSession } from "@/lib/auth-helpers";
import { canUseMemberChat, listChatPeers } from "@/lib/member-chat";

export default async function MemberChatPage() {
  const { user } = await requireRenderSession();
  if (!canUseMemberChat(user.role)) notFound();
  const peers = await listChatPeers(user.id);

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl">
        <h1 className="text-2xl font-semibold text-slate-950">Chat</h1>
        <p className="mt-1 mb-5 text-sm text-slate-600">Direct messages with members of your team.</p>
        <MemberChat viewerId={user.id} peers={peers} />
      </div>
    </AppShell>
  );
}
