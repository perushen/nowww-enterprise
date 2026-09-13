import Link from "next/link";
import { ArrowUpRight, Tag } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
export default function OffersPage() { return <AppShell><main id="main-content" className="container-app pb-20"><div className="page-intro"><span className="eyebrow">A LITTLE EXTRA</span><h1>Good things to look out for.</h1><p>Merchant offers will appear here when they&apos;re available.</p></div><div className="empty-panel"><Tag size={40} strokeWidth={1.2} /><h2>No confirmed offers right now.</h2><p>Browse the marketplace for current listings. We&apos;ll only show promotions with confirmed terms.</p><Link href="/explore" className="action-primary">Explore marketplace <ArrowUpRight size={16} /></Link></div></main></AppShell>; }
