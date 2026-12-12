-- Children parents add to their profile. They have no account.
CREATE TABLE "children" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "children_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "child_guardians" (
    "childId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "child_guardians_pkey" PRIMARY KEY ("childId","memberId")
);

CREATE INDEX "child_guardians_memberId_idx" ON "child_guardians"("memberId");

ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_childId_fkey" FOREIGN KEY ("childId") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- New permissions: see children, and correct or remove them.
INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'children:read'), (gen_random_uuid()::text, 'children:edit')
ON CONFLICT ("name") DO NOTHING;

-- Whoever can already see and correct members' dates of birth gets both from the start.
INSERT INTO "_PermissionProfileToScope" ("A", "B")
SELECT DISTINCT link."A", added."id"
FROM "_PermissionProfileToScope" link
JOIN "scopes" granted ON granted."id" = link."B" AND granted."name" = 'member:dates:edit'
CROSS JOIN "scopes" added
WHERE added."name" IN ('children:read', 'children:edit')
ON CONFLICT DO NOTHING;

INSERT INTO "_RoleToScope" ("A", "B")
SELECT DISTINCT link."A", added."id"
FROM "_RoleToScope" link
JOIN "scopes" granted ON granted."id" = link."B" AND granted."name" = 'member:dates:edit'
CROSS JOIN "scopes" added
WHERE added."name" IN ('children:read', 'children:edit')
ON CONFLICT DO NOTHING;
