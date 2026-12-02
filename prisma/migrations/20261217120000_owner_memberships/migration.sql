INSERT INTO "group_members" ("groupId", "memberId")
SELECT g."id", m."id" FROM "groups" g
CROSS JOIN "members" m JOIN "users" u ON u."id" = m."userId"
WHERE u."isSuperAdmin" = true
ON CONFLICT DO NOTHING;

INSERT INTO "department_memberships" ("departmentId", "memberId")
SELECT d."id", m."id" FROM "departments" d
CROSS JOIN "members" m JOIN "users" u ON u."id" = m."userId"
WHERE u."isSuperAdmin" = true
ON CONFLICT DO NOTHING;

INSERT INTO "fellowship_memberships" ("fellowshipId", "memberId")
SELECT f."id", m."id" FROM "fellowships" f
CROSS JOIN "members" m JOIN "users" u ON u."id" = m."userId"
WHERE u."isSuperAdmin" = true
ON CONFLICT DO NOTHING;

DELETE FROM "group_join_requests" r USING "members" m, "users" u
WHERE r."memberId" = m."id" AND m."userId" = u."id" AND u."isSuperAdmin" = true;
DELETE FROM "department_join_requests" r USING "members" m, "users" u
WHERE r."memberId" = m."id" AND m."userId" = u."id" AND u."isSuperAdmin" = true;
DELETE FROM "fellowship_membership_requests" r USING "members" m, "users" u
WHERE r."memberId" = m."id" AND m."userId" = u."id" AND u."isSuperAdmin" = true;
