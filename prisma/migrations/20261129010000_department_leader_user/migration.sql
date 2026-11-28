ALTER TABLE "departments" ADD COLUMN "leaderUserId" TEXT;

ALTER TABLE "departments" ADD CONSTRAINT "departments_leaderUserId_fkey"
    FOREIGN KEY ("leaderUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
