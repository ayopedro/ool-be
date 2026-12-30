-- CreateTable
CREATE TABLE "hymns" (
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "writers" JSONB NOT NULL,
    "verses" JSONB NOT NULL,
    "searchText" TEXT NOT NULL,

    CONSTRAINT "hymns_pkey" PRIMARY KEY ("number")
);
