import { prisma } from "../src/lib/db";
import { runSync } from "../src/lib/services/actions";

async function main(): Promise<void> {
  const actor = process.env.WORKER_ACTOR?.trim() || "scheduler";
  const tenants = await prisma.tenant.findMany({ select: { id: true, slug: true, name: true } });
  console.log(`worker: ${tenants.length} tenant(s)`);
  let failed = 0;
  for (const tenant of tenants) {
    try {
      const result = await runSync({
        db: prisma,
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        actor,
      });
      if (result.ok) {
        console.log(`worker: ${tenant.slug}: ${result.message}`);
      } else {
        console.log(`worker: ${tenant.slug}: skipped: ${result.message}`);
      }
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : "unknown error";
      console.error(`worker: ${tenant.slug}: failed: ${message}`);
    }
  }
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
