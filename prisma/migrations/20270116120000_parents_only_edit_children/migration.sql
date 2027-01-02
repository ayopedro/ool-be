-- Only parents edit or remove their children: the admin permission goes.
DELETE FROM "_PermissionProfileToScope" WHERE "B" IN (SELECT "id" FROM "scopes" WHERE "name" = 'children:edit');
DELETE FROM "_RoleToScope" WHERE "B" IN (SELECT "id" FROM "scopes" WHERE "name" = 'children:edit');
DELETE FROM "scopes" WHERE "name" = 'children:edit';
