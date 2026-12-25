-- CreateTable
CREATE TABLE "PilotStock" (
    "productId" TEXT NOT NULL,
    "units" INTEGER NOT NULL CHECK ("units" >= 0),
    "paused" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PilotStock_pkey" PRIMARY KEY ("productId")
);

-- CreateTable
CREATE TABLE "PilotReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "bookingId" TEXT,

    CONSTRAINT "PilotReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PilotReview_bookingId_key" ON "PilotReview"("bookingId");
