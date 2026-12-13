import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenantStore } from "@/lib/tenant-store";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dir = mkdtempSync(path.join(tmpdir(), "sieora-iso-"));
const databaseUrl = `file:${path.join(dir, "isolation.db")}`;
let prisma: PrismaClient;

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    cwd: root,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe("tenant isolation", () => {
  it("refuses a missing tenant id", () => {
    expect(() => createTenantStore(prisma, " ")).toThrow(/tenant_id/);
  });

  it("never reads or writes another tenant's rows", async () => {
    const tenantA = await prisma.tenant.create({ data: { name: "Tenant A", slug: "tenant-a" } });
    const tenantB = await prisma.tenant.create({ data: { name: "Tenant B", slug: "tenant-b" } });
    const storeA = createTenantStore(prisma, tenantA.id);
    const storeB = createTenantStore(prisma, tenantB.id);

    const profileA = await storeA.upsertProfile(
      "cust-a",
      { customerName: "Alpha Co", contactEmail: "a@example.com", confidence: "low" },
      {},
    );
    const profileB = await storeB.upsertProfile(
      "cust-b",
      { customerName: "Beta Co", contactEmail: "b@example.com", confidence: "low" },
      {},
    );
    const invoiceA = await storeA.createInvoice({
      externalInvoiceId: "ext-a",
      invoiceNumber: "A-100",
      customerProfileId: profileA.id,
      currency: "ZAR",
      totalAmount: 100,
      balanceDue: 100,
      issueDate: new Date("2026-12-01T00:00:00.000Z"),
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      status: "open",
    });
    await storeB.createInvoice({
      externalInvoiceId: "ext-b",
      invoiceNumber: "B-200",
      customerProfileId: profileB.id,
      currency: "ZAR",
      totalAmount: 50,
      balanceDue: 50,
      issueDate: new Date("2026-12-01T00:00:00.000Z"),
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      status: "open",
    });

    const visibleToA = await storeA.invoices();
    const visibleToB = await storeB.invoices();
    expect(visibleToA.map((invoice) => invoice.invoiceNumber)).toEqual(["A-100"]);
    expect(visibleToB.map((invoice) => invoice.invoiceNumber)).toEqual(["B-200"]);

    const crossed = await storeB.updateInvoice(invoiceA.id, { balanceDue: 1 });
    expect(crossed.count).toBe(0);
    const unchanged = await storeA.invoices();
    expect(unchanged[0]?.balanceDue).toBe(100);

    await storeA.createDraft({
      invoiceId: invoiceA.id,
      stage: 1,
      toEmail: "a@example.com",
      subject: "Invoice A-100",
      body: "Hello",
      originalBody: "Hello",
      supervisorStatus: "passed",
      approvalStatus: "pending",
    });
    expect(await storeB.drafts()).toEqual([]);
    expect((await storeA.audits()).every((row) => row.tenantId === tenantA.id)).toBe(true);

    const audit = await storeA.writeAudit({
      actor: "test",
      eventType: "guardrail_decision",
      entityType: "invoice",
      entityId: invoiceA.id,
      payload: { summary: "A only" },
    });
    expect(audit.tenantId).toBe(tenantA.id);
    expect((await storeB.audits()).some((row) => row.id === audit.id)).toBe(false);
  });
});
