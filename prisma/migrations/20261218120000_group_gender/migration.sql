-- Men-only or women-only groups. Null: open to everyone, as before.
ALTER TABLE "groups" ADD COLUMN "gender" "MemberGender";
