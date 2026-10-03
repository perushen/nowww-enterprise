import { jsonError } from "@/lib/api";
import { ControlRoomError } from "@/lib/control-room-cases";
import { logEvent } from "@/lib/observability";

/**
 * Turning a Control Room failure into a response.
 *
 * A ControlRoomError is written for the person reading it and carries the
 * official numbers where that matters, so it is passed through. Anything else
 * is logged by kind only -- a database error can quote a location -- and the
 * person is given the numbers rather than a stack trace.
 */
export function controlRoomFailure(err: unknown, requestId: string, route: string) {
  if (err instanceof ControlRoomError) return jsonError(err.message, err.status);
  logEvent("error", "control_room_failed", {
    requestId, route, outcome: "error", reason: err instanceof Error ? err.name : "unknown",
  });
  return jsonError("Something went wrong on our side. If anyone is in danger right now, call 10111 (police) or 10177 (ambulance).", 500);
}
