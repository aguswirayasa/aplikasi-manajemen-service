import NextAuth from "next-auth";
import { NextResponse } from "next/server";

import { authOptions, validateAuthEnvironment } from "../../../../auth";

const handler = NextAuth(authOptions);

type AuthRouteContext = { params: Promise<{ nextauth: string[] }> };

async function guardedHandler(request: Request, context: AuthRouteContext): Promise<Response> {
  const environment = validateAuthEnvironment();
  if (request.method === "POST") {
    const requestOrigin = request.headers.get("origin");
    if (requestOrigin) {
      try {
        if (new URL(requestOrigin).origin !== environment.origin.origin) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 });
        }
      } catch {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }
  return handler(request, context);
}

export function GET(request: Request, context: AuthRouteContext): Promise<Response> {
  return guardedHandler(request, context);
}

export function POST(request: Request, context: AuthRouteContext): Promise<Response> {
  return guardedHandler(request, context);
}
