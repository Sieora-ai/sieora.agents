"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function LoginPanel({ users }: { users: { email: string; name: string; blurb: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function signIn(email: string) {
    setBusy(email);
    setError(null);
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const payload = await response.json();
    setBusy(null);
    if (!response.ok) {
      setError(payload.error ?? "Sign-in failed.");
      return;
    }
    router.push("/agents/ar/connect");
    router.refresh();
  }

  return (
    <div className="mt-10 grid gap-4 md:grid-cols-3">
      {users.map((user) => (
        <button
          key={user.email}
          type="button"
          disabled={busy !== null}
          onClick={() => signIn(user.email)}
          className="rounded-2xl border border-line bg-card p-5 text-left shadow-card disabled:opacity-60"
        >
          <span className="block text-lg font-medium">{user.name}</span>
          <span className="mt-1 block text-sm text-muted">{user.blurb}</span>
          <span className="mt-4 block text-xs text-moss">{busy === user.email ? "Signing in…" : user.email}</span>
        </button>
      ))}
      {error && <p className="text-sm text-copper md:col-span-3">{error}</p>}
    </div>
  );
}
