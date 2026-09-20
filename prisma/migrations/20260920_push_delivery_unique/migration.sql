BEGIN;
-- Prevent enqueuers from inserting another duplicate during cleanup/indexing.
LOCK TABLE "NotificationDelivery" IN SHARE ROW EXCLUSIVE MODE;
-- Preserve historical attempts; detach duplicate deliveries rather than delete
-- them. Prefer an accepted send as the canonical row to prevent another push.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "notificationId", "deviceId"
    ORDER BY CASE WHEN "status" = 'SENT' THEN 0 ELSE 1 END, "createdAt", "id"
  ) AS n
  FROM "NotificationDelivery" WHERE "deviceId" IS NOT NULL
)
UPDATE "NotificationDelivery" AS d
SET "deviceId" = NULL,
    "status" = CASE WHEN d."status" = 'SENT' THEN d."status" ELSE 'ABANDONED'::"DeliveryStatus" END,
    "nextAttemptAt" = NULL,
    "lastError" = 'Duplicate delivery detached during deduplication migration'
FROM ranked WHERE d."id" = ranked."id" AND ranked.n > 1;
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationDelivery_notificationId_deviceId_key"
  ON "NotificationDelivery"("notificationId", "deviceId");
COMMIT;
