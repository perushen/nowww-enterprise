import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

/** Another request held the lock for longer than the caller was willing to wait. */
export class AdvisoryLockBusy extends Error {
  constructor(readonly key: string) {
    super("Another request is working on this right now.");
    this.name = "AdvisoryLockBusy";
  }
}

/**
 * How many advisory-lock holders one process runs at once.
 *
 * A holder keeps a pool connection for its transaction and usually needs a
 * second one for queries made through the global client. Ten holders at once --
 * measured with ten payouts to ten different merchants -- took all ten pool
 * connections as transactions, none could get a second, every one hit the
 * transaction timeout and answered 500, and the payouts were recorded anyway by
 * callbacks still running after their lock was gone. Capping holders keeps a
 * process's own lock users from exhausting its own pool.
 */
const MAX_LOCAL_HOLDERS = 2;
let holders = 0;
const queue: Array<() => void> = [];

async function takeSlot() {
  if (holders < MAX_LOCAL_HOLDERS) {
    holders++;
    return;
  }
  // Handed over directly in giveSlot, so `holders` never dips and a newcomer cannot jump the queue.
  await new Promise<void>((resolve) => queue.push(resolve));
}

function giveSlot() {
  const next = queue.shift();
  if (next) next();
  else holders--;
}

/**
 * Run `fn` while holding a Postgres transaction-scoped advisory lock on `key`.
 *
 * For a check-then-write that no unique index can express, such as "never pay
 * out more than is ready": two requests that both read the balance before
 * either writes both pass the check. Holding the lock across the read and the
 * write makes the second request wait, and its read then sees the first one's
 * write.
 *
 * The lock is `pg_try_advisory_xact_lock(hashtext(key))`, so it is released by
 * the transaction ending -- commit, rollback, a crashed process or a dropped
 * connection alike -- and can never be left held. It also works through a
 * transaction-mode connection pooler, which a session-level lock does not.
 *
 * TRY, and poll, rather than the blocking `pg_advisory_xact_lock`: a blocked
 * waiter sits on a pool connection for as long as it waits. Measured with the
 * blocking form: twenty simultaneous payouts for one merchant filled the pool
 * with waiters, the holder could not get a connection to read the balance,
 * every transaction timed out, and the orphaned callbacks then ran with no lock
 * at all -- six payouts recorded against one payout's worth of balance. Here a
 * waiter holds a connection for one round trip per attempt and none in between.
 *
 * `fn` receives the transaction client. Work done through it is atomic with the
 * lock. Work done through the global client is not part of the transaction, but
 * it is still serialised by the lock as long as it commits before `fn` returns,
 * which every non-transactional Prisma write does. (If the transaction itself
 * times out, `fn` keeps running without the lock; the process slot is held
 * until `fn` has actually finished so that at least nothing in this process
 * overlaps it. Work that must not outlive the lock belongs on `tx`.)
 *
 * Throws AdvisoryLockBusy if the lock is not free within `waitMs`.
 */
export async function withAdvisoryLock<T>(
  key: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { waitMs?: number; timeoutMs?: number } = {},
): Promise<T> {
  const deadline = Date.now() + (options.waitMs ?? 10_000);
  await takeSlot();
  let running: Promise<unknown> = Promise.resolve();
  try {
    for (let attempt = 1; ; attempt++) {
      const outcome = await prisma.$transaction(
        async (tx) => {
          const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_try_advisory_xact_lock(hashtext(${key}::text)) AS "locked"
          `;
          if (!rows[0]?.locked) return { acquired: false as const };
          const work = fn(tx);
          running = work.catch(() => undefined);
          return { acquired: true as const, value: await work };
        },
        { maxWait: 5_000, timeout: options.timeoutMs ?? 15_000 },
      );
      if (outcome.acquired) return outcome.value;
      if (Date.now() >= deadline) throw new AdvisoryLockBusy(key);
      // Backs off a little, and jittered, so a queue of waiters does not poll in step.
      await new Promise((resolve) => setTimeout(resolve, Math.min(200, 15 * attempt) + Math.floor(Math.random() * 20)));
    }
  } finally {
    await running;
    giveSlot();
  }
}
