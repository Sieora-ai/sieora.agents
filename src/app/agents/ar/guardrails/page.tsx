import { GuardrailsScreen } from "@/components/guardrails/GuardrailsScreen";
import { prisma } from "@/lib/db";
import { loadGuardrails } from "@/lib/services/queries";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Guardrails" };

export default async function GuardrailsPage() {
  const session = await requirePageSession();
  const data = await loadGuardrails(prisma, session.tenant.id);
  return <GuardrailsScreen policy={data.policy} autonomy={data.autonomy} profiles={data.profiles} />;
}
