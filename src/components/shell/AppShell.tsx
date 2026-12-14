"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { agents } from "@/lib/agents/registry";
import type { ShellData } from "@/lib/services/queries";

export function AppShell({ shell, children }: { shell: ShellData; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const onOutbound = pathname.startsWith("/agents/outbound");
  const activeAgent = onOutbound ? agents[1] : agents[0];
  const [menuOpen, setMenuOpen] = useState(false);
  const [killOn, setKillOn] = useState(shell.tenant.killSwitchEnabled);
  const [killBusy, setKillBusy] = useState(false);

  useEffect(() => {
    setKillOn(shell.tenant.killSwitchEnabled);
  }, [shell.tenant.killSwitchEnabled]);

  async function toggleKill() {
    setKillBusy(true);
    const next = !killOn;
    setKillOn(next);
    const response = await fetch("/api/kill-switch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    });
    setKillBusy(false);
    if (!response.ok) setKillOn(!next);
    router.refresh();
  }

  async function switchTenant(tenantId: string) {
    await fetch("/api/session/tenant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tenantId }),
    });
    router.refresh();
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[272px_minmax(0,1fr)]">
      <aside className="hidden border-r border-line bg-sand md:flex md:min-h-screen md:flex-col md:px-4 md:py-6">
        <Brand />
        <AgentList pathname={pathname} />
        {activeAgent.status === "active" && (
          <nav className="mt-6 space-y-1" aria-label="Billing and collections">
            {activeAgent.nav.map((item) => (
              <NavLink key={item.href} href={item.href} label={item.label} hint={item.hint} active={pathname === item.href} badge={item.href.endsWith("/inbox") ? shell.pendingDrafts : 0} />
            ))}
          </nav>
        )}
        <p className="mt-auto px-2 pt-8 text-xs leading-5 text-muted">Each tenant&apos;s invoices, drafts, and audit stay on their own tenant id.</p>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 border-b border-line bg-[#f7f4ee]/95 backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-3 md:px-8">
            <button type="button" className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm md:hidden" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen}>
              Menu
            </button>
            <div className="md:hidden">
              <Brand compact />
            </div>
            <div className="ml-auto flex items-center gap-3">
              <TenantControl memberships={shell.memberships} activeId={shell.tenant.id} onChange={switchTenant} />
              <KillControl on={killOn} busy={killBusy} onToggle={toggleKill} />
              <div className="hidden text-right sm:block">
                <div className="text-sm font-medium">{shell.user.name}</div>
                <button type="button" className="text-xs text-muted underline-offset-2 hover:underline" onClick={signOut}>
                  Sign out
                </button>
              </div>
            </div>
          </div>
          {menuOpen && (
            <div className="space-y-4 border-t border-line px-4 py-4 md:hidden">
              <AgentList pathname={pathname} onNavigate={() => setMenuOpen(false)} />
              {activeAgent.status === "active" && (
                <nav className="space-y-1" aria-label="Billing and collections">
                  {activeAgent.nav.map((item) => (
                    <NavLink key={item.href} href={item.href} label={item.label} hint={item.hint} active={pathname === item.href} badge={item.href.endsWith("/inbox") ? shell.pendingDrafts : 0} onClick={() => setMenuOpen(false)} />
                  ))}
                </nav>
              )}
              <button type="button" className="text-sm text-muted" onClick={signOut}>
                Sign out
              </button>
            </div>
          )}
          {killOn && (
            <div className="bg-copper px-4 py-2 text-sm text-white md:px-8">
              Kill switch is on for {shell.tenant.name}. Sieora will not queue or send reminders for this tenant.
            </div>
          )}
        </header>
        <main className="px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/agents/ar/connect" className={compact ? "" : "px-2"}>
      <span className="font-display text-3xl italic leading-none text-ink">Sieora</span>
      {!compact && <span className="mt-1 block text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Agents</span>}
    </Link>
  );
}

function AgentList({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <div className="mt-6 space-y-2">
      {agents.map((agent) => {
        const active = agent.id === "outbound" ? pathname.startsWith("/agents/outbound") : !pathname.startsWith("/agents/outbound");
        return (
          <Link
            key={agent.id}
            href={agent.href}
            onClick={onNavigate}
            className={`block rounded-xl border px-3 py-2.5 ${active ? "border-moss/30 bg-white" : "border-transparent hover:bg-white/70"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{agent.name}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${agent.status === "active" ? "bg-emerald-50 text-mossDeep" : "bg-stone-200/70 text-stone-600"}`}>
                {agent.status === "active" ? "Active" : "Coming soon"}
              </span>
            </div>
            <span className="mt-0.5 block text-xs leading-5 text-muted">{agent.description}</span>
          </Link>
        );
      })}
    </div>
  );
}

function NavLink({
  href,
  label,
  hint,
  active,
  badge,
  onClick,
}: {
  href: string;
  label: string;
  hint: string;
  active: boolean;
  badge: number;
  onClick?: () => void;
}) {
  return (
    <Link href={href} onClick={onClick} className={`flex items-center justify-between rounded-xl px-3 py-2 ${active ? "bg-ink text-white" : "text-ink hover:bg-white"}`}>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className={`block text-xs ${active ? "text-white/70" : "text-muted"}`}>{hint}</span>
      </span>
      {badge > 0 && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${active ? "bg-white/15" : "bg-moss text-white"}`}>{badge}</span>}
    </Link>
  );
}

function TenantControl({
  memberships,
  activeId,
  onChange,
}: {
  memberships: ShellData["memberships"];
  activeId: string;
  onChange: (tenantId: string) => void;
}) {
  if (memberships.length < 2) {
    return <div className="rounded-full border border-line bg-card px-3 py-1.5 text-sm">{memberships[0]?.name}</div>;
  }
  return (
    <label className="text-sm">
      <span className="sr-only">Tenant</span>
      <select
        className="rounded-full border border-line bg-card px-3 py-1.5"
        value={activeId}
        onChange={(event) => onChange(event.target.value)}
        aria-label="Switch tenant"
      >
        {memberships.map((membership) => (
          <option key={membership.id} value={membership.id}>
            {membership.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function KillControl({ on, busy, onToggle }: { on: boolean; busy: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Kill switch"
      disabled={busy}
      onClick={onToggle}
      className={`flex items-center gap-2 rounded-full border px-2 py-1.5 text-sm ${on ? "border-copper bg-copper text-white" : "border-line bg-card text-ink"}`}
    >
      <span className={`relative h-5 w-9 rounded-full ${on ? "bg-white/30" : "bg-stone-200"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${on ? "left-4" : "left-0.5"}`} />
      </span>
      <span className="hidden whitespace-nowrap pr-1 font-medium sm:inline">{on ? "Kill switch on" : "Kill switch"}</span>
    </button>
  );
}
