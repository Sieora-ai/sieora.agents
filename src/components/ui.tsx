export function PageHeader({ eyebrow, title, lede }: { eyebrow: string; title: string; lede: string }) {
  return (
    <header className="mb-8 max-w-3xl">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-moss">{eyebrow}</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink">{title}</h1>
      <p className="mt-3 text-sm leading-6 text-muted">{lede}</p>
    </header>
  );
}

const tones = {
  good: "bg-emerald-50 text-mossDeep",
  warn: "bg-amber-50 text-amber-900",
  bad: "bg-orange-50 text-copper",
  neutral: "bg-stone-100 text-stone-600",
  info: "bg-sky-50 text-sky-900",
} as const;

export function Pill({ tone, children }: { tone: keyof typeof tones; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card shadow-card ${className}`}>{children}</section>;
}
