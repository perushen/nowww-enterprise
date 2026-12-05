/**
 * The safety notice, carried in the app so it shows with no connection.
 *
 * The server's copy (lib/safety-notice.ts) is shown when it arrives; this one
 * is what a person sees when it cannot -- offline, or the server is down --
 * which is exactly when "call 10111" must not depend on a request succeeding.
 * tests/support.mts fails if the two drift apart.
 */
export const SAFETY_NOTICE =
  "NOWWW is not an emergency service. If anyone is in immediate danger, call 10111 (police) or 10177 (ambulance) now. This report goes to a NOWWW operator, who may take time to respond.";
