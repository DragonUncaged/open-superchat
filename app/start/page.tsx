import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import StartClient from "@/components/start/StartClient";
import { getSessionUser } from "@/lib/auth";
import { ownsPage } from "@/lib/creators";
import { signupOpen } from "@/lib/mode";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create your page · OpenSuperChat" };

// The step between having an account and having a dashboard.
export default async function StartPage() {
  if (!signupOpen()) notFound();
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/start");
  if (await ownsPage(user)) redirect("/dashboard");
  return <StartClient email={user.email} />;
}
