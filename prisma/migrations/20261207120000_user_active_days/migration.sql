-- Days each person used Oasis Connect, for active-member statistics.
-- CreateTable
CREATE TABLE "user_active_days" (
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,

    CONSTRAINT "user_active_days_pkey" PRIMARY KEY ("userId","date")
);

-- CreateIndex
CREATE INDEX "user_active_days_date_idx" ON "user_active_days"("date");

-- AddForeignKey
ALTER TABLE "user_active_days" ADD CONSTRAINT "user_active_days_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Start with the sign-ins already recorded in the audit log (UK dates), so the charts have history.
INSERT INTO "user_active_days" ("userId", "date")
SELECT DISTINCT a."userId", to_char((a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London', 'YYYY-MM-DD')
FROM "audit_events" a
JOIN "users" u ON u."id" = a."userId"
WHERE a."action" = 'login'
ON CONFLICT DO NOTHING;
