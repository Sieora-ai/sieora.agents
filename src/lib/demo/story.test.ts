import { describe, expect, it } from "vitest";
import { GOFLOW_BOOK, PRACTICE_BOOK } from "@/lib/demo/books";
import { forecastTenant } from "@/lib/demo/forecast";

const TODAY = "2026-12-13";

function row(book: ReturnType<typeof forecastTenant>, invoiceNumber: string) {
  const found = book.rows.find((item) => item.invoiceNumber === invoiceNumber);
  if (!found) throw new Error(`Missing ${invoiceNumber}`);
  return found;
}

describe("GoFlow BPO demo story", () => {
  const forecast = forecastTenant(GOFLOW_BOOK, TODAY);

  it("queues reminders only after the usual pay date, and holds the rest", () => {
    expect(row(forecast, "INV-1042")).toMatchObject({ action: "queue", stage: 1, confidence: "high" });
    expect(row(forecast, "INV-1048").action).toBe("skip");
    expect(row(forecast, "INV-1048").effectiveTriggerDate! > TODAY).toBe(true);
    expect(row(forecast, "INV-1055").effectiveTriggerDate! > TODAY).toBe(true);
    expect(row(forecast, "INV-1051")).toMatchObject({ action: "queue", stage: 1, confidence: "low" });
    expect(row(forecast, "INV-1060")).toMatchObject({ action: "queue", stage: 2 });
  });

  it("keeps VIP, disputed, and promised invoices out of the auto queue", () => {
    expect(row(forecast, "INV-1033")).toMatchObject({ action: "skip", isVip: true });
    expect(row(forecast, "INV-1020").status).toBe("disputed");
    expect(row(forecast, "INV-1020").action).toBe("skip");
    expect(row(forecast, "INV-1066").status).toBe("paused");
    expect(row(forecast, "INV-1066").action).toBe("skip");
  });

  it("splits open AR into past usual pay date, held window, and VIP", () => {
    const queued = forecast.rows.filter((item) => item.action === "queue").map((item) => item.invoiceNumber);
    expect(queued.sort()).toEqual(["INV-1042", "INV-1051", "INV-1060"]);
    expect(forecast.summary.pastUsual.amount).toBe(24800 + 6400 + 15750);
    expect(forecast.summary.held.amount).toBe(11250 + 31200);
    expect(forecast.summary.vip.amount).toBe(8640);
    expect(forecast.summary.total.amount).toBe(113240);
  });
});

describe("tenant books stay disjoint", () => {
  it("gives Sample Accounting Practice its own customers, invoices, and policy", () => {
    const goflow = forecastTenant(GOFLOW_BOOK, TODAY);
    const practice = forecastTenant(PRACTICE_BOOK, TODAY);
    const goflowInvoices = new Set(goflow.rows.map((item) => item.invoiceNumber));
    const practiceInvoices = new Set(practice.rows.map((item) => item.invoiceNumber));
    for (const invoiceNumber of practiceInvoices) {
      expect(goflowInvoices.has(invoiceNumber)).toBe(false);
    }
    expect(practice.rows.map((item) => item.customerName).sort()).toEqual([
      "Blue Finch Books",
      "Cobalt Legal",
      "Orchard Dental",
    ]);
    expect(row(practice, "ACP-2001").action).toBe("queue");
    expect(row(practice, "ACP-2008").effectiveTriggerDate! > TODAY).toBe(true);
    expect(row(practice, "ACP-2014")).toMatchObject({ action: "queue", confidence: "low" });
    expect(PRACTICE_BOOK.graceBufferBusinessDays).not.toBe(GOFLOW_BOOK.graceBufferBusinessDays);
    expect(practice.summary.total.amount).not.toBe(goflow.summary.total.amount);
  });
});
