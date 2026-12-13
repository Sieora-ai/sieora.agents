export type AgentNavItem = {
  href: string;
  label: string;
  hint: string;
};

export type AgentModule = {
  id: "ar" | "outbound";
  name: string;
  eyebrow: string;
  description: string;
  status: "active" | "coming_soon";
  href: string;
  nav: AgentNavItem[];
};

/**
 * Add a future Sieora agent by appending a module here and a route group
 * under src/app/agents/<id>. Tenant isolation stays in the store, not in the agent.
 */
export const agents: AgentModule[] = [
  {
    id: "ar",
    name: "Billing & Collections",
    eyebrow: "AR",
    description: "Payment profiles, guardrails, and reminder approvals.",
    status: "active",
    href: "/agents/ar/connect",
    nav: [
      { href: "/agents/ar/connect", label: "Connect & Sync", hint: "Accounting and email" },
      { href: "/agents/ar/guardrails", label: "Guardrails", hint: "Policy and profiles" },
      { href: "/agents/ar/inbox", label: "Approval Inbox", hint: "Review reminders" },
      { href: "/agents/ar/audit", label: "Audit Log", hint: "Every decision" },
    ],
  },
  {
    id: "outbound",
    name: "Outbound Agents",
    eyebrow: "Soon",
    description: "Sieora's outbound agents will use this same shell and tenant boundary.",
    status: "coming_soon",
    href: "/agents/outbound",
    nav: [],
  },
];

export function agentById(id: string): AgentModule | undefined {
  return agents.find((agent) => agent.id === id);
}
