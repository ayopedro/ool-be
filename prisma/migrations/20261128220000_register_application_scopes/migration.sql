INSERT INTO "scopes" ("id", "name")
VALUES
  (gen_random_uuid()::text, 'access:read'),
  (gen_random_uuid()::text, 'access:manage'),
  (gen_random_uuid()::text, 'audit:read'),
  (gen_random_uuid()::text, 'member:read'),
  (gen_random_uuid()::text, 'member:edit'),
  (gen_random_uuid()::text, 'member:manage'),
  (gen_random_uuid()::text, 'groups:write'),
  (gen_random_uuid()::text, 'groups:members:read'),
  (gen_random_uuid()::text, 'groups:members:write')
ON CONFLICT ("name") DO NOTHING;
