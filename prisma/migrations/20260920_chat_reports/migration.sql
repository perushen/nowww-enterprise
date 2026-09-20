-- CreateEnum
CREATE TYPE "ChatReportReason" AS ENUM ('SAFETY', 'HARASSMENT', 'SPAM', 'CONTACT_DETAILS', 'OTHER');

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "counterpartMutedAt" TIMESTAMP(3),
ADD COLUMN     "customerMutedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ChatReport" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "messageId" TEXT,
    "reportedById" TEXT NOT NULL,
    "reason" "ChatReportReason" NOT NULL,
    "supportCaseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChatReport_conversationId_createdAt_idx" ON "ChatReport"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatReport_reportedById_createdAt_idx" ON "ChatReport"("reportedById", "createdAt");

-- AddForeignKey
ALTER TABLE "ChatReport" ADD CONSTRAINT "ChatReport_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatReport" ADD CONSTRAINT "ChatReport_supportCaseId_fkey" FOREIGN KEY ("supportCaseId") REFERENCES "SupportCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

