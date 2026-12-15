import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";

async function main() {
  const values = z
    .object({
      BOOTSTRAP_ADMIN_EMAIL: z.string().trim().email().transform((value) => value.toLowerCase()),
      BOOTSTRAP_ADMIN_NAME: z.string().trim().min(1).max(100),
      BOOTSTRAP_ADMIN_PASSWORD: z.string().min(16).refine((value) => Buffer.byteLength(value) <= 72),
    })
    .safeParse(process.env);
  if (!values.success) {
    throw new Error("Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and a unique password of at least 16 characters and no more than 72 UTF-8 bytes.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("Set DATABASE_URL for the intended database before bootstrapping.");
  }

  const prisma = new PrismaClient();
  try {
    const { BOOTSTRAP_ADMIN_EMAIL: email, BOOTSTRAP_ADMIN_NAME: name, BOOTSTRAP_ADMIN_PASSWORD: password } = values.data;
    const passwordHash = await bcrypt.hash(password, 12);
    const created = await prisma.$transaction(async (tx) => {
      // Only a new installation may use this command. Never reset or elevate an existing user.
      if ((await tx.user.count()) !== 0) return false;
      await tx.user.create({ data: { email, name, passwordHash, role: "ADMIN" } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!created) {
      console.error("No changes made: this database already has user accounts.");
      process.exitCode = 1;
      return;
    }
    console.log("Created the first administrator. Remove the bootstrap credentials from the environment.");
  } catch {
    throw new Error("Admin setup failed. Verify the database target and that migrations are applied. No credentials were printed.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Admin setup failed.");
  process.exitCode = 1;
});
