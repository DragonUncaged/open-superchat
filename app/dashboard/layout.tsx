import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/auth/AccessDenied";
import DashboardProvider from "@/components/dashboard/DashboardProvider";
import { MEMBERS_HINT } from "@/lib/access";
import { getSessionUser, membershipsOf, type Membership } from "@/lib/auth";
import { CREATOR_COOKIE } from "@/lib/cookies";
import { acceptsPayments, ownsPage } from "@/lib/creators";
import { isMissingSchema } from "@/lib/db";
import { platformMode, signupOpen } from "@/lib/mode";

export const dynamic = "force-dynamic";

// Server-side gate for every /dashboard page. Middleware already required a
// session; here the account must be a member of at least one creator. The APIs
// check again on every request (lib/access.ts).
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  let list: Membership[];
  try {
    list = await membershipsOf(user);
  } catch (e) {
    if (!isMissingSchema(e)) throw e;
    return <p style={{ maxWidth: 560, margin: "20vh auto", padding: 20, font: "500 16px/1.6 'Space Grotesk'" }}>{MEMBERS_HINT}</p>;
  }
  if (!list.length) {
    // Someone who made a page but was since taken off its members has nothing to
    // start: /start would send them straight back here.
    if (signupOpen() && !(await ownsPage(user))) redirect("/start");
    return <AccessDenied email={user.email} />;
  }

  const wanted = (await cookies()).get(CREATOR_COOKIE)?.value;
  const { profile, home } = list.find((m) => m.profile.id === wanted) ?? list[0];
  return (
    <DashboardProvider
      creatorId={profile.id}
      creators={list.map((m) => ({ id: m.profile.id, name: m.profile.display_name }))}
      tipHref={platformMode() && profile.handle ? `/${profile.handle}/tip` : "/tip"}
      canStart={signupOpen() && !list.some((m) => m.profile.user_id === user.id)}
      accepting={acceptsPayments({ profile, home })}
    >
      {children}
    </DashboardProvider>
  );
}
