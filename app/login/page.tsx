"use client";

import { FormEvent, useState } from "react";
import Image from "next/image";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

import { APP_NAME } from "@/lib/brand";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const result = await signIn("credentials", {
      username: String(form.get("username") ?? ""),
      password: String(form.get("password") ?? ""),
      redirect: false,
      callbackUrl: "/dashboard",
    });
    setPending(false);
    if (!result || result.error) {
      setError("Username atau password salah.");
      return;
    }
    router.push(result.url ?? "/dashboard");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F4F8F8] px-4 py-10">
      <section className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-[#153B50]/10">
        <Image src="/images/agus-phone-logo.png" alt="" width={112} height={112} priority className="mx-auto mb-6 size-28 object-contain" />
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#087C8C]">{APP_NAME}</p>
        <h1 className="mt-2 text-3xl font-semibold text-[#153B50]">Masuk ke workspace</h1>
        <p className="mt-2 text-sm text-slate-600">Gunakan username dan password akun Anda.</p>
        <form className="mt-8 space-y-5" onSubmit={submit}>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="username">Username</label>
            <input
              className="h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-[#087C8C] focus:ring-2 focus:ring-[#087C8C]/20"
              id="username"
              name="username"
              autoComplete="username"
              required
              maxLength={128}
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="password">Password</label>
            <input
              className="h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-[#087C8C] focus:ring-2 focus:ring-[#087C8C]/20"
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={4096}
            />
          </div>
          {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : null}
          <button
            className="h-11 w-full rounded-lg bg-[#087C8C] px-4 font-semibold text-white transition hover:bg-[#066A78] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            {pending ? "Memeriksa…" : "Masuk"}
          </button>
        </form>
      </section>
    </main>
  );
}
