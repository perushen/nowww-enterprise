import type { Metadata } from "next";
import { ExploreHome } from "@/components/explore/explore-home";

export const metadata: Metadata = {
  title: "Explore",
  description: "Food, groceries, pharmacy, rides and more, from the stores that deliver to you.",
};

export default function ExplorePage() {
  return <ExploreHome />;
}
