import type { Prisma } from "@prisma/client";

export async function readChatPins(db: Prisma.TransactionClient, where: Prisma.ChatMessageWhereInput) {
  const rows = await db.chatMessage.findMany({
    where: { AND: [where, { deletedAt: null, pinnedAt: { not: null } }] },
    orderBy: [{ pinnedAt: "desc" }, { id: "desc" }],
    select: { id: true, body: true }, take: 20,
  });
  return rows.map(({ id, body }) => ({ id, preview: body.slice(0, 160) }));
}
