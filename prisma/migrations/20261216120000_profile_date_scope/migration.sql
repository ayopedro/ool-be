INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'member:dates:edit')
ON CONFLICT ("name") DO NOTHING;
