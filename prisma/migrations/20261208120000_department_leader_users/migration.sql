-- Leaders linked from a department's members didn't get the leader's permissions, which follow
-- "leaderUserId". Link their accounts.
UPDATE "departments" AS d
SET "leaderUserId" = m."userId"
FROM "members" AS m
WHERE d."leaderMemberId" = m."id"
  AND (d."leaderUserId" IS NULL OR d."leaderUserId" <> m."userId");
