"use client";

import { ArrowUpRight, Square } from "lucide-react";
import styles from "./noah-conversation.module.css";

/** A pending conversation read can be stopped without pretending to cancel an order. */
export function NoahSendControl({ loading, disabled, onStop, label = "Send message" }: { loading: boolean; disabled: boolean; onStop: () => void; label?: string }) {
  return loading
    ? <button type="button" className={"send-button " + styles.stop} onClick={event => { event.preventDefault(); onStop(); }} aria-label="Stop waiting for reply" title="Stop waiting for reply"><Square size={18} fill="currentColor" aria-hidden /></button>
    : <button type="submit" className="send-button" disabled={disabled} aria-label={label}><ArrowUpRight size={23} aria-hidden /></button>;
}
