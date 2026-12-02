INSERT INTO "roles" ("id", "name")
VALUES ('1ca470f4-4fa2-4c7f-a917-2fa5c9b8019b', 'worker')
ON CONFLICT ("name") DO NOTHING;

UPDATE "departments" SET "isPublic" = true WHERE "isPublic" = false;
