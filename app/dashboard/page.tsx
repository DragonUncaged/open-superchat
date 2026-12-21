import { redirect } from "next/navigation";

// The live feed is the dashboard's home until the earnings view lands.
export default function DashboardHome() {
  redirect("/dashboard/feed");
}
