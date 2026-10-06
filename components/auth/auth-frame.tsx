import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ShoppingBag, Sparkles, MapPin, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/site/logo";
import styles from "./auth.module.css";

export function AuthFrame({ children }: { children: React.ReactNode }) {
  return <div className={styles.page}>
    <header className={styles.header}><Logo height={24} /><Link href="/" className={styles.back}><ArrowLeft size={15} /> Back to NOWWW</Link></header>
    <main id="main-content" className={styles.layout}>
      <aside className={styles.story} aria-label="About NOWWW">
        <span className={styles.eyebrow}><span /> A little help, every day</span>
        <h2>Your day.<br />A little <em>easier.</em></h2>
        <p>Find what you need. Make a plan with Noah.<br />Bring your everyday requests together.</p>
        <div className={styles.scene} aria-hidden="true">
          <div className={styles.orbit} /><div className={styles.bag}><ShoppingBag size={59} strokeWidth={1.1} /></div>
          <div className={styles.plan}><span className={styles.miniIcon}><Sparkles size={18} /></span><div><small>Meet Noah</small><strong>A plan starts here.</strong></div><ArrowUpRight size={17} /></div>
          <div className={styles.nearby}><MapPin size={17} /><span>Something nearby.</span></div><span className={styles.sceneDot} />
        </div>
        <div className={styles.storyFooter}><ShieldCheck size={17} /><span>Your account. Your requests. One place.</span></div>
      </aside>
      <section className={styles.formPanel} aria-label="Your NOWWW account">{children}</section>
    </main>
    <footer className={styles.footer}><span>Anything. Anytime. Anywhere.</span><Link href="/help">Need a hand? <ArrowUpRight size={13} /></Link></footer>
  </div>;
}
