-- Church-wide settings: site banner, giving accounts, intercessor phone line.
CREATE TABLE "church_settings" (
    "id" TEXT NOT NULL,
    "intercessorPhone" TEXT,
    "givingAccounts" JSONB NOT NULL DEFAULT '[]',
    "bannerEnabled" BOOLEAN NOT NULL DEFAULT false,
    "bannerMessage" TEXT,
    "bannerTone" TEXT NOT NULL DEFAULT 'info',
    "bannerAudience" TEXT NOT NULL DEFAULT 'everyone',
    "bannerLinkUrl" TEXT,
    "bannerLinkLabel" TEXT,
    "bannerUpdatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "church_settings_pkey" PRIMARY KEY ("id")
);

-- New permissions.
INSERT INTO "scopes" ("id", "name")
VALUES
  (gen_random_uuid()::text, 'member:suspend'),
  (gen_random_uuid()::text, 'settings:manage')
ON CONFLICT ("name") DO NOTHING;

-- Suspending used to come with "Edit member records": keep it for everyone who had that.
INSERT INTO "_PermissionProfileToScope" ("A", "B")
SELECT DISTINCT link."A", suspend."id"
FROM "_PermissionProfileToScope" link
JOIN "scopes" granted ON granted."id" = link."B" AND granted."name" = 'member:edit'
CROSS JOIN "scopes" suspend
WHERE suspend."name" = 'member:suspend'
ON CONFLICT DO NOTHING;

INSERT INTO "_RoleToScope" ("A", "B")
SELECT DISTINCT link."A", suspend."id"
FROM "_RoleToScope" link
JOIN "scopes" granted ON granted."id" = link."B" AND granted."name" = 'member:edit'
CROSS JOIN "scopes" suspend
WHERE suspend."name" = 'member:suspend'
ON CONFLICT DO NOTHING;
