export type SummaryInvoice = {
  status: string;
  balanceDue: number;
  isVip: boolean;
  effectiveTriggerDate: string | null;
};

export type SummaryBucket = { amount: number; count: number };

export type ArSummary = {
  total: SummaryBucket;
  pastUsual: SummaryBucket;
  held: SummaryBucket;
  vip: SummaryBucket;
};

export function summarizeAr(invoices: SummaryInvoice[], today: string): ArSummary {
  const total = bucket();
  const pastUsual = bucket();
  const held = bucket();
  const vip = bucket();

  for (const invoice of invoices) {
    if (!(invoice.balanceDue > 0)) continue;
    if (invoice.status === "paid" || invoice.status === "void") continue;
    add(total, invoice.balanceDue);
    if (invoice.status !== "open") continue;
    if (invoice.isVip) {
      add(vip, invoice.balanceDue);
      continue;
    }
    if (!invoice.effectiveTriggerDate) continue;
    if (today > invoice.effectiveTriggerDate) add(pastUsual, invoice.balanceDue);
    else add(held, invoice.balanceDue);
  }

  return { total, pastUsual, held, vip };
}

function bucket(): SummaryBucket {
  return { amount: 0, count: 0 };
}

function add(target: SummaryBucket, amount: number) {
  target.amount = Math.round((target.amount + amount) * 100) / 100;
  target.count += 1;
}
