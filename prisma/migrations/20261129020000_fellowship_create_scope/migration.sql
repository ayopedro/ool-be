INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'fellowships:create')
ON CONFLICT ("name") DO NOTHING;
