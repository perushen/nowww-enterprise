import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/site/logo";
import styles from "./legal-page.module.css";

export const PRIVACY_EMAIL = "support@nowww.co.za";
export const PRIVACY_REQUEST_URL = `mailto:${PRIVACY_EMAIL}?subject=nowww%20privacy%20request`;
export const DELETION_REQUEST_URL = `mailto:${PRIVACY_EMAIL}?subject=Delete%20my%20nowww%20data`;

const originalRevision = { date: "2026-10-08", label: "8 October 2026" };

export function LegalPage({ title, summary, children, revision = originalRevision }: {
  title: string;
  summary: string;
  children: ReactNode;
  revision?: { date: string; label: string };
}) {
  return <div className={styles.page}>
    <header className={styles.header}>
      <Logo />
      <nav aria-label="Privacy navigation"><Link href="/">Home</Link><Link href="/privacy">Privacy</Link><Link href="/data-deletion">Data deletion</Link></nav>
    </header>
    <main id="main-content" className={styles.main}>
      <div className={styles.intro}>
        <p className={styles.eyebrow}>YOUR INFORMATION</p>
        <h1>{title}</h1>
        <p className={styles.summary}>{summary}</p>
        <p className={styles.updated}>Last updated: <time dateTime={revision.date}>{revision.label}</time></p>
      </div>
      <article className={styles.content}>{children}</article>
    </main>
    <footer className={styles.footer}><span>nowww / Your world, handled.</span><Link href={PRIVACY_REQUEST_URL}>Contact us about privacy</Link></footer>
  </div>;
}
