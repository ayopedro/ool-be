CREATE TABLE "counselling_requests" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "counselling_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "counselling_requests_createdAt_id_idx" ON "counselling_requests"("createdAt", "id");
