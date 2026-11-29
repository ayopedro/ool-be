CREATE TABLE "livestream_settings" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "livestream_settings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'livestream:manage')
ON CONFLICT ("name") DO NOTHING;
