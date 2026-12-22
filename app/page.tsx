import { redirect } from "next/navigation";
import HomePage from "@/components/home/HomePage";
import { platformMode, signupOpen } from "@/lib/mode";

export const dynamic = "force-dynamic";

// Self-hosted: the site is one creator's, so the front door is their tip page.
// Platform: the front page is the site's own and must not favour any creator.
export default function Home() {
  if (!platformMode()) redirect("/tip");
  return <HomePage open={signupOpen()} />;
}
