CREATE TABLE "bulletins" (
    "id" TEXT NOT NULL,
    "sundayDate" DATE NOT NULL,
    "objectKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bulletins_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bulletins_sundayDate_key" ON "bulletins"("sundayDate");

INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'bulletins:write')
ON CONFLICT ("name") DO NOTHING;
