"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";
import styles from "./noah-welcome-portrait.module.css";

export function NoahWelcomePortrait({ thinking = false, large = false, greeting = false }: {
  thinking?: boolean; large?: boolean; greeting?: boolean;
}) {
  const [curious, setCurious] = useState(false);
  useEffect(() => {
    if (!curious) return;
    const timer = setTimeout(() => setCurious(false), 550);
    return () => clearTimeout(timer);
  }, [curious]);
  const frame = thinking ? "thinking" : curious ? "curious" : "calm";
  const shape = <span className={styles.shape} aria-hidden="true" style={{ "--noah-surface": `url("/noah/iris-${frame}.webp")` } as CSSProperties}>
    {(["calm", "curious", "thinking"] as const).map(key => <Image key={key}
      src={`/noah/iris-${key}.webp`} width={256} height={256} alt="" loading="eager" unoptimized
      draggable={false} data-current={key === frame} />)}
  </span>;
  return <span className={styles.portrait} data-large={large} data-pose={frame}>
    {greeting ? <button type="button" aria-label="Say hello to Noah" onClick={() => {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setCurious(true);
    }}>{shape}</button> : shape}
  </span>;
}
