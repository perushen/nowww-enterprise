DO $$ BEGIN
  CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID','PENDING','PAID','FAILED','REFUNDED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "supabaseId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_supabaseId_key" ON "User"("supabaseId");

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'zar';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'UNPAID';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "stripeSessionId" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "stripePaymentIntentId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Booking_stripeSessionId_key" ON "Booking"("stripeSessionId");
