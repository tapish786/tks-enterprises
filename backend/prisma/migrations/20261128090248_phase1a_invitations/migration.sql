-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Invitation" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "invitedById" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_userId_status_idx" ON "Invitation"("userId", "status");

-- CreateIndex
CREATE INDEX "Invitation_invitedById_createdAt_idx" ON "Invitation"("invitedById", "createdAt");

-- CreateIndex
CREATE INDEX "Invitation_status_expiresAt_idx" ON "Invitation"("status", "expiresAt");

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddCheckConstraint
ALTER TABLE "User"
ADD CONSTRAINT "User_active_password_hash_check"
CHECK (
    "status" <> 'ACTIVE'::"UserStatus"
    OR ("passwordHash" IS NOT NULL AND length(btrim("passwordHash")) > 0)
);

-- AddCheckConstraint
ALTER TABLE "Invitation"
ADD CONSTRAINT "Invitation_status_timestamps_check"
CHECK (
    ("status" = 'PENDING'::"InvitationStatus" AND "acceptedAt" IS NULL AND "revokedAt" IS NULL)
    OR ("status" = 'ACCEPTED'::"InvitationStatus" AND "acceptedAt" IS NOT NULL AND "revokedAt" IS NULL)
    OR ("status" = 'REVOKED'::"InvitationStatus" AND "revokedAt" IS NOT NULL AND "acceptedAt" IS NULL)
    OR ("status" = 'EXPIRED'::"InvitationStatus" AND "acceptedAt" IS NULL AND "revokedAt" IS NULL)
);
