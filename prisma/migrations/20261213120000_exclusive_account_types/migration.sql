INSERT INTO "_RoleToUser" ("A", "B")
SELECT role."id", user_record."id"
FROM "roles" AS role
CROSS JOIN "users" AS user_record
WHERE role."name" = 'admin'
  AND user_record."permissionProfileId" IS NOT NULL
ON CONFLICT ("A", "B") DO NOTHING;

DELETE FROM "_RoleToUser" AS link
USING "roles" AS role
WHERE link."A" = role."id"
  AND role."name" NOT IN ('admin', 'worker', 'member');

INSERT INTO "_RoleToUser" ("A", "B")
SELECT role."id", user_record."id"
FROM "roles" AS role
CROSS JOIN "users" AS user_record
WHERE role."name" = 'member'
  AND NOT EXISTS (
    SELECT 1
    FROM "_RoleToUser" AS link
    WHERE link."B" = user_record."id"
  )
ON CONFLICT ("A", "B") DO NOTHING;

WITH ranked_roles AS (
  SELECT
    link."A",
    link."B",
    ROW_NUMBER() OVER (
      PARTITION BY link."B"
      ORDER BY
        CASE role."name"
          WHEN 'admin' THEN 1
          WHEN 'worker' THEN 2
          WHEN 'member' THEN 3
          ELSE 4
        END,
        role."id"
    ) AS position
  FROM "_RoleToUser" AS link
  JOIN "roles" AS role ON role."id" = link."A"
)
DELETE FROM "_RoleToUser" AS link
USING ranked_roles
WHERE link."A" = ranked_roles."A"
  AND link."B" = ranked_roles."B"
  AND ranked_roles.position > 1;

CREATE UNIQUE INDEX "_RoleToUser_B_key" ON "_RoleToUser"("B");
