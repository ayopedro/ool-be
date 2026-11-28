CREATE TABLE "permission_profiles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    CONSTRAINT "permission_profiles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "permission_profiles_name_key" ON "permission_profiles"("name");

ALTER TABLE "users" ADD COLUMN "permissionProfileId" TEXT;
CREATE INDEX "users_permissionProfileId_idx" ON "users"("permissionProfileId");
ALTER TABLE "users" ADD CONSTRAINT "users_permissionProfileId_fkey"
    FOREIGN KEY ("permissionProfileId") REFERENCES "permission_profiles"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "_PermissionProfileToScope" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,
    CONSTRAINT "_PermissionProfileToScope_AB_pkey" PRIMARY KEY ("A", "B")
);

CREATE INDEX "_PermissionProfileToScope_B_index" ON "_PermissionProfileToScope"("B");
ALTER TABLE "_PermissionProfileToScope" ADD CONSTRAINT "_PermissionProfileToScope_A_fkey"
    FOREIGN KEY ("A") REFERENCES "permission_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "_PermissionProfileToScope" ADD CONSTRAINT "_PermissionProfileToScope_B_fkey"
    FOREIGN KEY ("B") REFERENCES "scopes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
