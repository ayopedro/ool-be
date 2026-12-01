-- The church no longer shares its Zoom room on the website. Reword the regular services added in
-- 20261202120000_rosters_group_leaders, leaving any description someone has since rewritten.
UPDATE "events"
SET "description" = regexp_replace("description", ', on the livestream or on Zoom \(ID 612 910 0568\)', ' or on the livestream')
WHERE "description" LIKE '%Zoom (ID 612 910 0568)%'
  AND "repeat" IS NOT NULL
  AND "departmentId" IS NULL
  AND "groupId" IS NULL;
