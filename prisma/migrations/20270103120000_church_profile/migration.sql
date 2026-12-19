-- CreateTable
CREATE TABLE "church_profile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "formalName" TEXT NOT NULL,
    "venueName" TEXT,
    "streetAddress" TEXT NOT NULL,
    "town" TEXT NOT NULL,
    "postcode" TEXT NOT NULL,
    "email" TEXT,
    "mapUrl" TEXT,
    "foundedYear" INTEGER,
    "services" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "church_profile_pkey" PRIMARY KEY ("id")
);

-- Start from the details the website and emails showed until now.
INSERT INTO "church_profile" ("id", "name", "formalName", "venueName", "streetAddress", "town", "postcode", "email", "mapUrl", "foundedYear", "services", "updatedAt")
VALUES (
  'church',
  'Oasis of Life',
  'RCCG Oasis of Life',
  'Oasis of Life Centre',
  '118-120 Lodge Road',
  'Southampton',
  'SO14 6QS',
  'info@rccgsouthampton.org',
  NULL,
  2006,
  '[{"name":"Sunday Services","day":"Sundays","times":["9:00am - 10:45am","11:00am - 1:00pm"],"online":true,"note":null},{"name":"Midweek Service","day":"Wednesdays","times":["7:00pm - 8:00pm"],"online":true,"note":null},{"name":"Prayer Hour","day":"Fridays","times":["6:00pm - 7:00pm"],"online":true,"note":null}]',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;
