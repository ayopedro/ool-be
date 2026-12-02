CREATE TABLE "_PermissionProfileToUser" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,
    CONSTRAINT "_PermissionProfileToUser_AB_pkey" PRIMARY KEY ("A", "B")
);

CREATE INDEX "_PermissionProfileToUser_B_index" ON "_PermissionProfileToUser"("B");

ALTER TABLE "_PermissionProfileToUser"
  ADD CONSTRAINT "_PermissionProfileToUser_A_fkey"
  FOREIGN KEY ("A") REFERENCES "permission_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_PermissionProfileToUser"
  ADD CONSTRAINT "_PermissionProfileToUser_B_fkey"
  FOREIGN KEY ("B") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_PermissionProfileToUser" ("A", "B")
SELECT "permissionProfileId", "id"
FROM "users"
WHERE "permissionProfileId" IS NOT NULL;

ALTER TABLE "users" DROP CONSTRAINT "users_permissionProfileId_fkey";
DROP INDEX "users_permissionProfileId_idx";
ALTER TABLE "users" DROP COLUMN "permissionProfileId";
