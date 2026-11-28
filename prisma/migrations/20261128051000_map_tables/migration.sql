ALTER TABLE "Role" RENAME TO "roles";
ALTER TABLE "roles" RENAME CONSTRAINT "Role_pkey" TO "roles_pkey";
ALTER INDEX "Role_name_key" RENAME TO "roles_name_key";

ALTER TABLE "Scope" RENAME TO "scopes";
ALTER TABLE "scopes" RENAME CONSTRAINT "Scope_pkey" TO "scopes_pkey";
ALTER INDEX "Scope_name_key" RENAME TO "scopes_name_key";

ALTER TABLE "User" RENAME TO "users";
ALTER TABLE "users" RENAME CONSTRAINT "User_pkey" TO "users_pkey";
ALTER TABLE "users" RENAME CONSTRAINT "User_roleId_fkey" TO "users_roleId_fkey";
ALTER INDEX "User_email_key" RENAME TO "users_email_key";
