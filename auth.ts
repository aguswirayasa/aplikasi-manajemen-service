import CredentialsProvider from "next-auth/providers/credentials";
import type { NextAuthOptions, User } from "next-auth";

import { prisma } from "./lib/server/db";
import { loginThrottle } from "./server/login-throttle";
import { verifyPassword } from "./server/passwords";
import type { AuthUserRecord, Role } from "./server/access";

export type { AuthUserRecord } from "./server/access";
export { LOGIN_THROTTLE_POLICY } from "./server/login-throttle";

const SESSION_MAX_AGE = 24 * 60 * 60;
const MAX_USERNAME_BYTES = 128;
const MAX_PASSWORD_BYTES = 4_096;

export type AuthEnvironment = { secret: string; origin: URL };

export function validateAuthEnvironment(env: NodeJS.ProcessEnv = process.env): AuthEnvironment {
  const secret = (env.AUTH_SECRET ?? env.NEXTAUTH_SECRET)?.trim();
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET is required");

  const rawNextAuthUrl = env.NEXTAUTH_URL?.trim();
  if (!rawNextAuthUrl) throw new Error("NEXTAUTH_URL is required");

  let origin: URL;
  try {
    origin = new URL(rawNextAuthUrl);
  } catch {
    throw new Error("NEXTAUTH_URL must be a valid URL");
  }
  if (origin.protocol !== "http:" && origin.protocol !== "https:") {
    throw new Error("NEXTAUTH_URL must use HTTP or HTTPS");
  }
  if (origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error("NEXTAUTH_URL must be a canonical origin");
  }
  if (env.NODE_ENV === "production" && origin.protocol !== "https:") {
    throw new Error("NEXTAUTH_URL must use HTTPS in production");
  }

  const rawAuthOrigin = env.AUTH_ORIGIN?.trim();
  if (rawAuthOrigin) {
    let authOrigin: URL;
    try {
      authOrigin = new URL(rawAuthOrigin);
    } catch {
      throw new Error("AUTH_ORIGIN must be a valid URL");
    }
    if (
      (authOrigin.protocol !== "http:" && authOrigin.protocol !== "https:") ||
      authOrigin.pathname !== "/" ||
      authOrigin.search ||
      authOrigin.hash ||
      authOrigin.username ||
      authOrigin.password
    ) {
      throw new Error("AUTH_ORIGIN must be a canonical origin");
    }
    if (authOrigin.origin !== origin.origin) throw new Error("AUTH_ORIGIN must match NEXTAUTH_URL");
  }

  return { secret, origin };
}

function isRole(value: string): value is Role {
  return value === "admin" || value === "teknisi";
}

function validPositiveId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

async function findUser(username: string): Promise<AuthUserRecord | null> {
  return prisma.user.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      password: true,
      namaLengkap: true,
      role: true,
      cabangId: true,
      aktif: true,
      authVersion: true,
    },
  });
}

export async function authorizeCredentials(
  credentials: Record<string, unknown> | undefined,
  lookup: (username: string) => Promise<AuthUserRecord | null> = findUser,
): Promise<User | null> {
  const username = credentials?.username;
  const password = credentials?.password;
  if (
    typeof username !== "string" ||
    !username.trim() ||
    Buffer.byteLength(username, "utf8") > MAX_USERNAME_BYTES ||
    typeof password !== "string" ||
    !password ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    return null;
  }

  try {
    const user = await lookup(username);
    if (
      !user ||
      !validPositiveId(user.id) ||
      !user.aktif ||
      !isRole(user.role) ||
      !Number.isSafeInteger(user.authVersion) ||
      user.authVersion < 0 ||
      (user.role !== "admin" && !validPositiveId(user.cabangId ?? 0)) ||
      !(await verifyPassword(password, user.password))
    ) {
      return null;
    }

    return {
      id: String(user.id),
      name: user.namaLengkap,
      authVersion: user.authVersion,
    };
  } catch {
    return null;
  }
}

export const authOptions: NextAuthOptions = {
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  useSecureCookies: process.env.NODE_ENV === "production",
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE,
  },
  jwt: {
    maxAge: SESSION_MAX_AGE,
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Username dan password",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        validateAuthEnvironment();
        const username = typeof credentials?.username === "string" ? credentials.username : "<invalid>";
        const headers = request?.headers ?? {};
        if (!loginThrottle.check(username, headers)) return null;
        const user = await authorizeCredentials(credentials);
        if (user) loginThrottle.clear(username);
        else loginThrottle.recordFailure(username, headers);
        return user;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id && Number.isSafeInteger(user.authVersion) && user.authVersion >= 0) {
        token.sub = String(user.id);
        token.authVersion = user.authVersion;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      if (session.user && Number.isSafeInteger(token.authVersion)) {
        session.user.authVersion = Number(token.authVersion);
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      try {
        const destination = new URL(url, baseUrl);
        return destination.origin === new URL(baseUrl).origin ? destination.toString() : baseUrl;
      } catch {
        return baseUrl;
      }
    },
  },
};
