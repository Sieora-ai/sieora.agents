import { addBusinessDays, addCalendarDays, type HolidaySet } from "@/lib/engines/business-days";
import type { InvoiceStatus, ReplyClassification } from "@/lib/types";

export type InvoicePatch = {
  status?: Extract<InvoiceStatus, "open" | "disputed" | "paused">;
  pauseUntil?: string | null;
};

export type TriageResult = {
  classification: ReplyClassification;
  actionTaken: string;
  escalateToHuman: boolean;
  autoReply: false;
  cancelPendingDrafts: boolean;
  invoicePatch: InvoicePatch;
};

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Reply triage state machine. It never sends an automatic reply.
 * proof_of_payment pauses 5 business days for a cash match.
 * dispute halts reminders immediately.
 * promise_to_pay pauses until the promised date plus one business day.
 * out_of_office defers the next reminder until the return date.
 * unknown goes to a person with the invoice left unchanged.
 */
export function triageReply(input: {
  classification: ReplyClassification;
  today: string;
  promisedDate?: string | null;
  returnDate?: string | null;
  holidays?: HolidaySet;
}): TriageResult {
  const holidays = input.holidays ?? new Set<string>();
  switch (input.classification) {
    case "proof_of_payment":
      return {
        classification: input.classification,
        actionTaken: "paused_for_cash_matching",
        escalateToHuman: true,
        autoReply: false,
        cancelPendingDrafts: true,
        invoicePatch: {
          status: "paused",
          pauseUntil: addBusinessDays(input.today, 5, holidays),
        },
      };
    case "dispute":
      return {
        classification: input.classification,
        actionTaken: "halted_reminders_escalated",
        escalateToHuman: true,
        autoReply: false,
        cancelPendingDrafts: true,
        invoicePatch: {
          status: "disputed",
          pauseUntil: null,
        },
      };
    case "promise_to_pay": {
      if (!input.promisedDate) {
        return {
          classification: input.classification,
          actionTaken: "escalate_missing_promise_date",
          escalateToHuman: true,
          autoReply: false,
          cancelPendingDrafts: true,
          invoicePatch: {},
        };
      }
      return {
        classification: input.classification,
        actionTaken: "paused_until_promise_plus_one_business_day",
        escalateToHuman: false,
        autoReply: false,
        cancelPendingDrafts: true,
        invoicePatch: {
          status: "paused",
          pauseUntil: addBusinessDays(input.promisedDate, 1, holidays),
        },
      };
    }
    case "out_of_office": {
      if (!input.returnDate) {
        return {
          classification: input.classification,
          actionTaken: "escalate_missing_return_date",
          escalateToHuman: true,
          autoReply: false,
          cancelPendingDrafts: false,
          invoicePatch: {},
        };
      }
      if (input.returnDate <= input.today) {
        return {
          classification: input.classification,
          actionTaken: "return_date_already_reached",
          escalateToHuman: true,
          autoReply: false,
          cancelPendingDrafts: false,
          invoicePatch: {},
        };
      }
      return {
        classification: input.classification,
        actionTaken: "deferred_until_return_date",
        escalateToHuman: false,
        autoReply: false,
        cancelPendingDrafts: true,
        invoicePatch: {
          status: "paused",
          pauseUntil: addCalendarDays(input.returnDate, -1),
        },
      };
    }
    case "unknown":
      return {
        classification: "unknown",
        actionTaken: "routed_to_human_review",
        escalateToHuman: true,
        autoReply: false,
        cancelPendingDrafts: false,
        invoicePatch: {},
      };
    default: {
      const never: never = input.classification;
      throw new Error(`Unknown classification ${String(never)}`);
    }
  }
}

export function classifyReplyText(text: string): {
  classification: ReplyClassification;
  promisedDate: string | null;
  returnDate: string | null;
} {
  const normalized = text.toLowerCase();
  const date = extractDate(text);

  if (/\bdispute\b|\bincorrect invoice\b|\bnot our invoice\b|\bdo not owe\b|\bdon't owe\b/.test(normalized)) {
    return { classification: "dispute", promisedDate: null, returnDate: null };
  }
  if (
    !/\bnot paid\b|\bunpaid\b|\bhaven't paid\b|\bhave not paid\b/.test(normalized) &&
    /proof of payment|\bremittance\b|\bpayment made\b|\balready paid\b|\bhave paid\b|\bpaid this\b/.test(normalized)
  ) {
    return { classification: "proof_of_payment", promisedDate: null, returnDate: null };
  }
  if (/out of office|out-of-office|\booo\b|on leave|annual leave|automatic reply/.test(normalized)) {
    return { classification: "out_of_office", promisedDate: null, returnDate: date };
  }
  if (/will pay|promise to pay|paying on|settle on|payment will be|we'll pay|we will pay/.test(normalized)) {
    return { classification: "promise_to_pay", promisedDate: date, returnDate: null };
  }
  return { classification: "unknown", promisedDate: null, returnDate: null };
}

export function extractDate(text: string): string | null {
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso && isRealDate(iso[1])) return iso[1];

  const dmy = text.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})\b/i,
  );
  if (dmy) {
    const isoDate = toIso(Number(dmy[3]), MONTHS[dmy[2].toLowerCase()], Number(dmy[1]));
    if (isoDate) return isoDate;
  }

  const mdy = text.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/i,
  );
  if (mdy) {
    return toIso(Number(mdy[3]), MONTHS[mdy[1].toLowerCase()], Number(mdy[2]));
  }
  return null;
}

function toIso(year: number, month: number, day: number): string | null {
  if (!month || day < 1 || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isRealDate(iso) ? iso : null;
}

function isRealDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() + 1 === Number(match[2]) && date.getUTCDate() === Number(match[3]);
}
