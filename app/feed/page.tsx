import { redirect } from "next/navigation";

/** Explore moved to /explore; old links and bookmarks still arrive. */
export default function FeedPage() {
  redirect("/explore");
}
