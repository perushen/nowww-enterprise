"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styles from "./noah-welcome-portrait.module.css";

export function NoahWelcomePortrait({ thinking = false, large = false, greeting = false, replyTurn = 0 }: {
  thinking?: boolean; large?: boolean; greeting?: boolean; replyTurn?: number;
}) {
  const portrait = useRef<HTMLSpanElement>(null);
  const [curious, setCurious] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const current = portrait.current;
    if (!current) return;
    let inView = typeof IntersectionObserver === "undefined";
    function update() { setVisible(inView && !document.hidden); }
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= .15;
      update();
    }, { threshold: .15 });
    observer?.observe(current);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    if (!curious) return;
    const timer = setTimeout(() => setCurious(false), 780);
    return () => clearTimeout(timer);
  }, [curious]);
  const frame = thinking ? "thinking" : curious ? "curious" : "calm";
  const gesture = thinking ? "think" : curious ? "giggle" : replyTurn ? "reply" : "hello";
  const shape = <span key={gesture + replyTurn} className={styles.shape} data-gesture={gesture} aria-hidden="true">
    {(["calm", "curious", "thinking"] as const).map(key => <Image key={key}
      src={`/noah/iris-${key}.webp`} width={256} height={256} alt="" loading="eager" unoptimized
      draggable={false} data-current={key === frame} />)}
    {gesture === "hello" && <span className={styles.lids}><i /><i /></span>}
  </span>;
  return <span ref={portrait} className={styles.portrait} data-large={large} data-pose={frame} data-visible={visible}>
    {greeting ? <button type="button" aria-label="Say hello to Noah" onClick={() => {
      if (!thinking) setCurious(true);
    }}>{shape}</button> : shape}
  </span>;
}
