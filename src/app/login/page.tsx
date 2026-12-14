import { redirect } from "next/navigation";
import { LoginPanel } from "@/components/login/LoginPanel";
import { DEMO_USERS } from "@/lib/demo/users";
import { getSession } from "@/lib/session";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/agents/ar/connect");
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-moss">Billing & Collections</p>
      <h1 className="mt-3 font-display text-6xl italic text-ink">Sieora</h1>
      <p className="mt-4 max-w-xl text-base leading-7 text-muted">
        A portal for practices and the businesses they look after. GoFlow BPO is tenant 1. Sample Accounting Practice is tenant 2. A sign-in only opens the tenants it belongs to.
      </p>
      <LoginPanel users={DEMO_USERS.map((user) => ({ email: user.email, name: user.name, blurb: user.blurb }))} />
    </main>
  );
}
