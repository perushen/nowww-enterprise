"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useSession } from "@/lib/store";
import { NoahCustomerProfile } from "./noah-customer-profile";

/** Opening existing consent/edit/delete controls never changes saved memory. */
export function NoahMemoryControls() {
  const owner = useSession(s => s.userId), role = useSession(s => s.role);
  return owner && role === "USER" ? <AccountMemoryControls key={owner} /> : <Link href="/auth/sign-in?next=%2Fagent" className="text-link">Sign in to manage Noah’s memory</Link>;
}
function AccountMemoryControls() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="my-3">
    <button type="button" className="action-secondary" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Manage Noah’s memory</button>
    {open && <div id={id}><NoahCustomerProfile autoInvite /></div>}
  </div>;
}
