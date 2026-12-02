-- On 2 December a deploy ran `prisma migrate dev` against production. Prisma's schema can't
-- describe the one-account-type index added by 20261213120000_exclusive_account_types, so it
-- generated a migration (20261202164507) inside the deploy container that dropped it. That file
-- never reached the repository, and every deploy since has stopped on the drift.
--
-- This brings the history in line with production and the schema: the index stays dropped and
-- the code keeps one account type per person.
DROP INDEX IF EXISTS "_RoleToUser_B_key";

-- Anyone who ended up with two account types meanwhile keeps the highest one.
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

-- Forget the record of the migration whose file never existed, so Prisma's checks pass again.
DO $$
BEGIN
  IF to_regclass('"_prisma_migrations"') IS NOT NULL THEN
    DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261202164507';
  END IF;
END $$;
