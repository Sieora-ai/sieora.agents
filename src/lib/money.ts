export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoneyPlain(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundMoney(amount));
  return `${currency} ${formatted}`;
}

export function formatMoney(amount: number, currency: string): string {
  return formatMoneyPlain(amount, currency);
}

export function amountMentioned(body: string, amount: number): boolean {
  const rounded = roundMoney(amount);
  const fixed = rounded.toFixed(2);
  const [whole, cents] = fixed.split(".");
  const withCommas = `${Number(whole).toLocaleString("en-US")}.${cents}`;
  return body.includes(withCommas) || body.includes(fixed);
}
