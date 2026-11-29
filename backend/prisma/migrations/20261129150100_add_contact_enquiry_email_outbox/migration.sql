-- Contact enquiry and transactional email outbox persistence.
CREATE TYPE "ContactEnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'CLOSED');

CREATE TYPE "EmailOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

CREATE TYPE "EmailOutboxKind" AS ENUM ('CONTACT_NOTIFICATION', 'EMAIL_VERIFICATION');

CREATE TABLE "ContactEnquiry" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "phone" VARCHAR(40),
    "service" VARCHAR(120) NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "status" "ContactEnquiryStatus" NOT NULL DEFAULT 'NEW',
    "idempotencyKey" VARCHAR(80) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ContactEnquiry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContactEnquiry_idempotencyKey_key"
ON "ContactEnquiry"("idempotencyKey");

CREATE INDEX "ContactEnquiry_status_createdAt_idx"
ON "ContactEnquiry"("status", "createdAt");

CREATE INDEX "ContactEnquiry_email_createdAt_idx"
ON "ContactEnquiry"("email", "createdAt");

CREATE TABLE "EmailOutbox" (
    "id" UUID NOT NULL,
    "kind" "EmailOutboxKind" NOT NULL,
    "status" "EmailOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "recipient" VARCHAR(320) NOT NULL,
    "encryptedData" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "enquiryId" UUID,
    "challengeId" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMPTZ(6),
    "sentAt" TIMESTAMPTZ(6),
    "lastErrorCode" VARCHAR(80),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailOutbox_idempotencyKey_key"
ON "EmailOutbox"("idempotencyKey");

CREATE INDEX "EmailOutbox_status_availableAt_idx"
ON "EmailOutbox"("status", "availableAt");

CREATE INDEX "EmailOutbox_enquiryId_idx"
ON "EmailOutbox"("enquiryId");

CREATE INDEX "EmailOutbox_challengeId_idx"
ON "EmailOutbox"("challengeId");

ALTER TABLE "EmailOutbox"
ADD CONSTRAINT "EmailOutbox_enquiryId_fkey"
FOREIGN KEY ("enquiryId") REFERENCES "ContactEnquiry"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EmailOutbox"
ADD CONSTRAINT "EmailOutbox_challengeId_fkey"
FOREIGN KEY ("challengeId") REFERENCES "EmailVerificationChallenge"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
