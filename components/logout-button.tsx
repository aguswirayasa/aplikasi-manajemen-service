"use client";

import { signOut } from "next-auth/react";

export function LogoutButton() {
  return (
    <button
      className="rounded-md border border-white/30 px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
      onClick={() => signOut({ callbackUrl: "/login" })}
      type="button"
    >
      Keluar
    </button>
  );
}
