"use client";

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg px-6 py-24">
      <h1 className="font-display text-4xl">Something went wrong</h1>
      <p className="mt-3 text-sm text-muted">{error.message}</p>
      <button type="button" className="mt-6 rounded-full bg-ink px-4 py-2 text-sm text-white" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
