import { redirect } from "next/navigation";
import { getSessionAdmin, getSessionEmail } from "@/lib/auth";
import AccessDenied from "@/components/auth/AccessDenied";

export const dynamic = "force-dynamic";

// Server-side allowlist gate for every /dashboard page. Middleware already
// required a session; here we require the email to be on the admins list.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await getSessionAdmin();
  if (admin) return <>{children}</>;

  const email = await getSessionEmail();
  if (!email) redirect("/login");
  return <AccessDenied email={email} />;
}
