-- Push devices and durable notification delivery.
--
-- Notifications were rows in a table that a customer, merchant or driver only
-- saw with the tab open. A driver whose phone is locked cannot answer an offer
-- that lapses in 45 seconds, so the offer deadlines added in the previous
-- migration are meaningless without a way to reach the device.
--
-- Delivery is recorded separately from the notification: a notification that
-- was created is not evidence that anyone was told.
--
-- Additive only.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DevicePlatform') THEN
        CREATE TYPE "DevicePlatform" AS ENUM ('WEB', 'IOS', 'ANDROID');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DeliveryChannel') THEN
        CREATE TYPE "DeliveryChannel" AS ENUM ('WEB_PUSH', 'EXPO_PUSH');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DeliveryStatus') THEN
        CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'ABANDONED');
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "PushDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "token" TEXT NOT NULL,
    "publicKey" TEXT,
    "authSecret" TEXT,
    "audience" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "deviceId" TEXT,
    "channel" "DeliveryChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- One row per device token: re-registering the same device updates it rather
-- than accumulating duplicates that would each get their own notification.
CREATE UNIQUE INDEX IF NOT EXISTS "PushDevice_token_key" ON "PushDevice"("token");
CREATE INDEX IF NOT EXISTS "PushDevice_userId_enabled_idx" ON "PushDevice"("userId", "enabled");
CREATE INDEX IF NOT EXISTS "PushDevice_enabled_revokedAt_idx" ON "PushDevice"("enabled", "revokedAt");

CREATE INDEX IF NOT EXISTS "NotificationDelivery_status_nextAttemptAt_idx"
    ON "NotificationDelivery"("status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS "NotificationDelivery_notificationId_idx"
    ON "NotificationDelivery"("notificationId");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PushDevice_userId_fkey') THEN
        ALTER TABLE "PushDevice"
            ADD CONSTRAINT "PushDevice_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotificationDelivery_notificationId_fkey') THEN
        ALTER TABLE "NotificationDelivery"
            ADD CONSTRAINT "NotificationDelivery_notificationId_fkey"
            FOREIGN KEY ("notificationId") REFERENCES "Notification"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotificationDelivery_deviceId_fkey') THEN
        ALTER TABLE "NotificationDelivery"
            ADD CONSTRAINT "NotificationDelivery_deviceId_fkey"
            FOREIGN KEY ("deviceId") REFERENCES "PushDevice"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END
$$;
