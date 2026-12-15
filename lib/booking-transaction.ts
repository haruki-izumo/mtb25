import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Serialize changes to the round schedule across app instances.
 * A single lock also covers bookings that check a shared interviewer.
 * Acquire it before any schedule reads. At READ COMMITTED, a waiter then sees
 * the winner's committed schedule on its next statement.
 */
export function withBookingTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      // Fixed app namespace; transaction-scoped and automatically released.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1836347953, 1)`;
      return work(tx);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
