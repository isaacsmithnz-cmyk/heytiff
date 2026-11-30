import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing/landing";
import { auth0 } from "@/lib/auth0";

/* THE FRONT PAGE FOR SOMEONE SIGNED IN. A signed-in visit to `/` goes Home
   (src/proxy.ts), so the app's mark at the top of the sidebar comes here to
   show it: the same page, with Open HeyTiff where Sign in stands (Isaac, 30
   November 2026: "clicking the tiff symbol in top left should bring you to
   tiff landing"). Signed out, the front page's address is `/`. */

export const metadata: Metadata = {
  title: { absolute: "HeyTiff" },
  description: "The office for a trade business, with Tiff to run it.",
};

export default async function About() {
  const session = await auth0.getSession();
  if (!session) redirect("/");
  return <Landing open={session.orgId ? "/dashboard" : "/start"} />;
}
