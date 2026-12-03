/** Pure recipient configuration; no session, cookie or privileged worker access. */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "").split(",").map(email => email.trim().toLowerCase()).filter(Boolean);
}
