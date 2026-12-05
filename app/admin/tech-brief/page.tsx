import { redirect } from "next/navigation";

/** Tech brief is public at /tech-brief (no admin firewall). */
export default function AdminTechBriefRedirect() {
  redirect("/tech-brief");
}
