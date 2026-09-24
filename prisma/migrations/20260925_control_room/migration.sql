-- Control Room: asking for help the way you ask for a ride.
--
-- Responder organisations and their members, requests for help, and an
-- append-only timeline for each request. See docs/CONTROL_ROOM.md.
--
-- Additive: three nullable columns on "User" and four new tables. Nothing
-- existing is altered or dropped, and no existing row changes meaning.


-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "idVerifiedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "idVerifiedById" TEXT,
ADD COLUMN IF NOT EXISTS "safetyTermsAcceptedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ResponderOrg" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "services" TEXT[],
    "regionLabel" TEXT NOT NULL,
    "centreLat" DOUBLE PRECISION NOT NULL,
    "centreLng" DOUBLE PRECISION NOT NULL,
    "radiusKm" DOUBLE PRECISION NOT NULL,
    "fees" JSONB NOT NULL,
    "psiraNumber" TEXT,
    "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    "approvalNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResponderOrg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ResponderMember" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResponderMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SafetyCase" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "urgency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracyM" DOUBLE PRECISION,
    "place" TEXT,
    "description" TEXT,
    "safeToTalk" BOOLEAN NOT NULL DEFAULT true,
    "feeCents" INTEGER NOT NULL,
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "orgId" TEXT,
    "acceptedById" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "enRouteAt" TIMESTAMP(3),
    "arrivedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SafetyCaseEvent" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "previousState" TEXT,
    "nextState" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyCaseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ResponderOrg_approvalStatus_idx" ON "ResponderOrg"("approvalStatus");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ResponderMember_userId_key" ON "ResponderMember"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ResponderMember_orgId_active_idx" ON "ResponderMember"("orgId", "active");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SafetyCase_reference_key" ON "SafetyCase"("reference");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SafetyCase_status_submittedAt_idx" ON "SafetyCase"("status", "submittedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SafetyCase_userId_submittedAt_idx" ON "SafetyCase"("userId", "submittedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SafetyCase_orgId_status_idx" ON "SafetyCase"("orgId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SafetyCaseEvent_caseId_createdAt_idx" ON "SafetyCaseEvent"("caseId", "createdAt");

-- AddForeignKey
ALTER TABLE "ResponderMember" ADD CONSTRAINT "ResponderMember_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "ResponderOrg"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResponderMember" ADD CONSTRAINT "ResponderMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyCase" ADD CONSTRAINT "SafetyCase_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyCase" ADD CONSTRAINT "SafetyCase_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "ResponderOrg"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyCaseEvent" ADD CONSTRAINT "SafetyCaseEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "SafetyCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

