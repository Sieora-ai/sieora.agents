"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, PageHeader, Pill } from "@/components/ui";

type ConnectionCard = {
  provider: string;
  label: string;
  kind: "accounting" | "email";
  description: string;
  status: string;
  accessScope: string;
  externalAccountName: string | null;
  lastSyncAt: string | null;
  oauthConfigured: boolean;
};

export function ConnectScreen({ connections }: { connections: ConnectionCard[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const quickbooks = connections.find((connection) => connection.provider === "quickbooks");

  async function connect(provider: string, kind: "accounting" | "email", accessScope: string) {
    setBusy(provider);
    setMessage(null);
    const response = await fetch("/api/connections", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "connect",
        provider,
        accessScope: kind === "accounting" ? "read_only" : accessScope,
      }),
    });
    const payload = await response.json();
    setBusy(null);
    setMessage(payload.message ?? payload.error ?? "Connection updated.");
    router.refresh();
  }

  async function disconnect(provider: string) {
    setBusy(provider);
    const response = await fetch("/api/connections", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "disconnect", provider }),
    });
    const payload = await response.json();
    setBusy(null);
    setMessage(payload.message ?? payload.error);
    router.refresh();
  }

  async function sync(provider: string) {
    setBusy(`sync-${provider}`);
    const response = await fetch("/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider }),
    });
    const payload = await response.json();
    setBusy(null);
    setMessage(payload.message ?? payload.error);
    router.refresh();
  }

  const accounting = connections.filter((connection) => connection.kind === "accounting");
  const email = connections.filter((connection) => connection.kind === "email");

  return (
    <div>
      <PageHeader
        eyebrow="Billing & Collections"
        title="Connect & sync"
        lede="Link a ledger and a mailbox. The sandbox connector loads a due-on-receipt book immediately, with no live credentials. Sieora reads invoices. It cannot create payments, credit notes, or write-offs."
      />

      <div className={`mb-6 rounded-2xl border px-4 py-3 text-sm leading-6 ${quickbooks?.status === "connected" ? "border-amber-200 bg-amber-50 text-amber-950" : "border-line bg-card text-muted"}`}>
        QuickBooks Online can send its own invoice reminders. Turn those off for customers Sieora manages, or the same client can receive two emails for one invoice.
      </div>

      {message && <p className="mb-6 rounded-xl border border-line bg-white px-4 py-3 text-sm">{message}</p>}

      <Group title="Accounting">{accounting.map((connection) => (
        <ProviderCard key={connection.provider} connection={connection} busy={busy} onConnect={connect} onDisconnect={disconnect} onSync={sync} />
      ))}</Group>
      <Group title="Email">{email.map((connection) => (
        <ProviderCard key={connection.provider} connection={connection} busy={busy} onConnect={connect} onDisconnect={disconnect} onSync={sync} />
      ))}</Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted">{title}</h2>
      <div className="grid gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}

function ProviderCard({
  connection,
  busy,
  onConnect,
  onDisconnect,
  onSync,
}: {
  connection: ConnectionCard;
  busy: string | null;
  onConnect: (provider: string, kind: "accounting" | "email", scope: string) => void;
  onDisconnect: (provider: string) => void;
  onSync: (provider: string) => void;
}) {
  const [scope, setScope] = useState(connection.accessScope);
  const connected = connection.status === "connected";
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-medium">{connection.label}</h3>
          <p className="mt-1 text-sm leading-6 text-muted">{connection.description}</p>
        </div>
        <Pill tone={connected ? "good" : "neutral"}>{connected ? "Connected" : "Not connected"}</Pill>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Scope</dt>
          <dd className="mt-1">{connection.kind === "email" && !connected ? (
            <select className="rounded-lg border border-line bg-white px-2 py-1" value={scope} onChange={(event) => setScope(event.target.value)} aria-label={`${connection.label} scope`}>
              <option value="read_only">Read-only</option>
              <option value="draft_and_send">Draft and send</option>
            </select>
          ) : (
            <span>{connection.accessScope === "draft_and_send" ? "Draft and send" : "Read-only"}</span>
          )}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Last sync</dt>
          <dd className="mt-1">{connection.kind === "accounting" ? connection.lastSyncAt ?? "Never" : "Not a ledger"}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs uppercase tracking-wide text-muted">Account</dt>
          <dd className="mt-1">{connection.externalAccountName ?? "—"}</dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        {connected ? (
          <button type="button" className="rounded-full border border-line px-3 py-1.5 text-sm" disabled={busy === connection.provider} onClick={() => onDisconnect(connection.provider)}>
            Disconnect
          </button>
        ) : (
          <button type="button" className="rounded-full bg-ink px-3 py-1.5 text-sm text-white disabled:opacity-60" disabled={busy === connection.provider} onClick={() => onConnect(connection.provider, connection.kind, scope)}>
            Connect sandbox
          </button>
        )}
        {connection.kind === "accounting" && connected && (
          <button type="button" className="rounded-full bg-moss px-3 py-1.5 text-sm text-white disabled:opacity-60" disabled={busy === `sync-${connection.provider}`} onClick={() => onSync(connection.provider)}>
            {busy === `sync-${connection.provider}` ? "Syncing…" : "Run read-only sync"}
          </button>
        )}
        {!connected && connection.oauthConfigured && (
          <a className="rounded-full border border-line px-3 py-1.5 text-sm" href={`/api/oauth/${connection.provider}/start?scope=${scope}`}>
            Connect live
          </a>
        )}
      </div>
      {!connected && !connection.oauthConfigured && (
          <p className="mt-3 text-xs text-muted">Live OAuth is unset. The sandbox connector is ready.</p>
        )}
    </Card>
  );
}
