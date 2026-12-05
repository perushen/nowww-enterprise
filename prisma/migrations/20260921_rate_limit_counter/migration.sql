-- A rate-limit counter that outlives the instance that saw the request.
--
-- The limiter is a fixed window held in each server process's memory. That is
-- honest about itself in lib/rate-limit.ts — "on a serverless deployment each
-- instance keeps its own counter, so the effective limit is the policy times
-- the number of live instances" — and it is the wrong shape for the routes
-- where each request costs money: a billed Mapbox route, a payment provider
-- session, a third-party model call. Ten instances means ten times the policy,
-- and the number of instances is decided by the traffic, which is decided by
-- the caller.
--
-- One row per key per window. The count is advanced by a single upsert that
-- also rolls the window over, so two instances racing produce one counter and
-- not two.
--
-- Additive: a new table, nothing else touched.

CREATE TABLE IF NOT EXISTS "RateLimitCounter" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowEnd" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitCounter_pkey" PRIMARY KEY ("key")
);

-- Expired rows are swept opportunistically; this is what makes that cheap.
CREATE INDEX IF NOT EXISTS "RateLimitCounter_windowEnd_idx" ON "RateLimitCounter"("windowEnd");
