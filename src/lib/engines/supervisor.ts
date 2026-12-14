import { amountMentioned } from "@/lib/money";

const THREAT_PATTERNS: RegExp[] = [
  /legal action/i,
  /lawsuit/i,
  /\battorney\b/i,
  /\blawyer\b/i,
  /collections agency/i,
  /debt collector/i,
  /or else/i,
  /\bcourt\b/i,
  /garnish/i,
  /credit bureau/i,
  /we will sue/i,
  /final warning/i,
  /blacklist/i,
  /\bidiot\b/i,
  /\bstupid\b/i,
  /pay up/i,
];

const COMMERCIAL_PATTERNS: RegExp[] = [
  /credit note/i,
  /write-?off/i,
  /\bwaiver\b/i,
  /\bwaive\b/i,
  /\bdiscount\b/i,
  /\brefund\b/i,
];

const BANK_PATTERNS: RegExp[] = [
  /account number/i,
  /bank account/i,
  /routing number/i,
  /\biban\b/i,
  /\bswift\b/i,
  /sort code/i,
  /branch code/i,
];

export type SupervisorResult = {
  status: "passed" | "flagged";
  notes: string[];
};

export function superviseDraft(input: {
  subject: string;
  body: string;
  invoiceNumber: string;
  amountDue: number;
  currency: string;
}): SupervisorResult {
  const notes: string[] = [];
  const body = input.body ?? "";
  const subject = input.subject ?? "";
  const combined = `${subject}\n${body}`;

  if (!body.trim() || !subject.trim()) {
    notes.push("Subject and body are both required.");
  }

  if (!body.includes(input.invoiceNumber)) {
    notes.push(`Invoice number ${input.invoiceNumber} is missing from the body.`);
  }

  if (!amountMentioned(body, input.amountDue)) {
    notes.push("The open balance does not appear accurately in the body.");
  }

  if (input.currency && !body.includes(input.currency)) {
    notes.push(`Currency ${input.currency} is missing from the body.`);
  }

  const threat = THREAT_PATTERNS.find((pattern) => pattern.test(combined));
  if (threat) notes.push("Tone check failed: the draft contains threatening or coercive language.");

  const commercial = COMMERCIAL_PATTERNS.find((pattern) => pattern.test(combined));
  if (commercial) {
    notes.push("The draft offers a discount, credit note, write-off, or refund. Sieora cannot do that.");
  }

  const bank = BANK_PATTERNS.find((pattern) => pattern.test(combined));
  if (bank) notes.push("The draft includes bank details. Sieora must not invent payment instructions.");

  const stripped = stripKnownNumbers(body, input.invoiceNumber, input.amountDue);
  if (/\d{8,}/.test(stripped)) {
    notes.push("The draft contains an unexpected long number that looks like a bank account.");
  }

  return { status: notes.length === 0 ? "passed" : "flagged", notes };
}

function stripKnownNumbers(body: string, invoiceNumber: string, amount: number): string {
  const amountDigits = amount.toFixed(2).replace(".", "");
  return body.split(invoiceNumber).join("").split(amountDigits).join("").replace(/[.,\s]/g, "");
}

export function supervisorNotesText(result: SupervisorResult): string {
  if (result.status === "passed") {
    return "Passed tone, invoice number, amount, and capability checks.";
  }
  return result.notes.join(" ");
}
