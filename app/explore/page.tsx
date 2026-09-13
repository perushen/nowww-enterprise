import { Suspense } from "react";
import type { Metadata } from "next";
import { ExploreHome } from "@/components/explore/explore-home";

export const metadata: Metadata = {
  title: "Explore",
  description: "Discover products, businesses, services, rides and everyday plans on NOWWW.",
};

export default function ExplorePage() {
  return <Suspense fallback={<main className="container-app empty-panel" aria-busy="true">Opening Explore…</main>}><ExploreHome /></Suspense>;
}
