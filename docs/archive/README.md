# Archive

Point-in-time records. Nothing here is deleted, and nothing here should be
trusted as current: each one was true on the day it was written and several
describe faults that have since been fixed or gates that have since moved.

**For the current state, read `docs/PILOT.md`, `docs/HANDOVER_MASTER_PROMPT.md`,
and `https://nowww.co.za/api/health`** — the last of which is derived rather
than written down, and so cannot go stale.

| Archived | What it was | What to read instead |
| --- | --- | --- |
| `HANDOVER.md` | The engineering handover as of 20 Sep | `docs/HANDOVER_MASTER_PROMPT.md` |
| `MOBILE_CONTINUITY.md` | Mobile state and intentions | `docs/MOBILE_BUILD.md` |
| `NOWWW_GAP_MATRIX.md` | Pilot gap matrix, last updated 20 Sep | `docs/PILOT.md`, `/api/health` |
| `PILOT_DRY_RUN.md` | The dry-run script before a real pilot existed | `docs/PILOT.md` |
| `PILOT_GO_LIVE_CHECKLIST.md` | Nineteen lines of go-live checks | `docs/PILOT.md` |
| `PRODUCTION_READINESS.md` | Readiness as prose | `/api/health`, which derives it |
| `NOWWW_EVACUATION_REPORT.md` | A migration record | — |
| `CONTINUATION_2026-09-22.md`, `TOMORROW.md` | Continuation notes for the next session | `docs/HANDOVER_MASTER_PROMPT.md` |
| `BUILD_PROMPT.md`, `GO_LIVE_PROMPT.md` | Earlier agent briefs | `docs/HANDOVER_MASTER_PROMPT.md` |
| `CURRENT_STATE_AUDIT.md`, `NOWWW_BRIEF_PROGRESS.md`, `ENTERPRISE_PROGRESS_2026-09-08.md`, `enterprise/PROGRESS.md` | Progress reports | `docs/PILOT.md` |
| `EXPLORE_2_IMPLEMENTATION_2026-09-13.md`, `MAGIC_LINK_FIX_2026-09-13.md`, `PAYMENT_READINESS_2026-09-13.md`, `AGENTIC_COMMERCE_2026-09-20.md` | Implementation write-ups | the code, and the tests named in them |
| `FRESHSTOP_PILOT_HANDOVER.md`, `enterprise/MOBILE_HANDOFF.md` | Earlier handovers | `docs/HANDOVER_MASTER_PROMPT.md` |

They are kept because they carry reasoning that the code does not: why a thing
was built the way it was, and what was known at the time. That is worth having
when a decision looks strange a month later. It is not worth acting on.
