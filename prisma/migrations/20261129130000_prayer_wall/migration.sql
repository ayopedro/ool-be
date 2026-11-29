CREATE TABLE "prayer_requests" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "message" TEXT NOT NULL,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prayer_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "prayer_supports" (
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prayer_supports_pkey" PRIMARY KEY ("requestId","userId")
);

CREATE INDEX "prayer_requests_archivedAt_createdAt_id_idx" ON "prayer_requests"("archivedAt", "createdAt", "id");
CREATE INDEX "prayer_supports_userId_idx" ON "prayer_supports"("userId");

ALTER TABLE "prayer_supports" ADD CONSTRAINT "prayer_supports_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "prayer_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prayer_supports" ADD CONSTRAINT "prayer_supports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
