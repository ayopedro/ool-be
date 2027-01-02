-- What members do for a living, hidden from other members unless they choose to show it.
ALTER TABLE "members" ADD COLUMN "occupation" VARCHAR(80),
ADD COLUMN "occupationVisible" BOOLEAN NOT NULL DEFAULT false;
