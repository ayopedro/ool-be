CREATE TYPE "TestimonyStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "testimonies" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "anonymous" BOOLEAN NOT NULL,
    "status" "TestimonyStatus" NOT NULL DEFAULT 'PENDING',
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "testimonies_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "testimonies_status_createdAt_id_idx" ON "testimonies"("status", "createdAt", "id");
CREATE INDEX "testimonies_authorId_idx" ON "testimonies"("authorId");
ALTER TABLE "testimonies" ADD CONSTRAINT "testimonies_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
