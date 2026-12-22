import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { consumeLoginAttempt } from "@/lib/login-throttle";
import { readSessionVersion } from "@/lib/session-version";
import { prisma } from "@/lib/prisma";

const sessionUserSelect = {
  id: true,
  role: true,
  avatarColor: true,
  name: true,
  email: true,
  timezone: true,
  sessionVersion: true,
} as const;

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export type SessionUser = {
  id: string;
  name?: string | null;
  email?: string | null;
  role: Role;
  avatarColor: string;
  timezone?: string;
};

declare module "next-auth" {
  interface User {
    role: Role;
    sessionVersion?: number;
    avatarColor: string;
  }

  interface Session {
    user: SessionUser;
  }
}

const authSecret =
  process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: authSecret,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        if (!await consumeLoginAttempt(parsed.data.email, request.headers)) return null;

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email.toLowerCase() },
          select: { ...sessionUserSelect, passwordHash: true },
        });
        if (!user) return null;

        const valid = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash,
        );
        if (!valid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          avatarColor: user.avatarColor,
          timezone: user.timezone,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        if (!user.id || user.sessionVersion === undefined || readSessionVersion(user.sessionVersion) === null) return null;
        token.id = user.id;
        token.sessionVersion = user.sessionVersion;
        token.role = user.role;
        token.avatarColor = user.avatarColor;
        token.timezone = user.timezone;
        return token;
      }
      const version = readSessionVersion(token.sessionVersion);
      if (typeof token.id !== "string" || !token.id || version === null) return null;
      const current = await prisma.user.findUnique({ where: { id: token.id }, select: sessionUserSelect });
      if (!current || current.sessionVersion !== version) return null;
      return { ...token, sessionVersion: version, role: current.role, avatarColor: current.avatarColor,
        timezone: current.timezone, name: current.name, email: current.email };
    },
    async session({ session, token }) {
      if (!token.id) {
        // Downstream requireSession redirects when id is missing
        session.user = {
          ...session.user,
          id: "",
          role: "MEMBER",
          avatarColor: "#2563eb",
        };
        return session;
      }
      session.user = {
        ...session.user,
        id: String(token.id),
        name: typeof token.name === "string" ? token.name : session.user.name,
        email:
          typeof token.email === "string" ? token.email : session.user.email,
        role: token.role as Role,
        avatarColor: String(token.avatarColor ?? "#2563eb"),
        timezone: typeof token.timezone === "string" ? token.timezone : undefined,
      };
      return session;
    },
  },
  trustHost: true,
});
