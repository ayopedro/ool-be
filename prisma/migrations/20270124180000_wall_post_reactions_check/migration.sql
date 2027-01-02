-- A reaction belongs to exactly one thing: let that include group and department wall posts,
-- added in 20270124170000_wall_post_reactions without widening this check.
ALTER TABLE "feed_reactions" DROP CONSTRAINT "feed_reactions_one_source_check";
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_one_source_check" CHECK (
    num_nonnulls(
        "announcementId",
        "recognitionId",
        "memberPostId",
        "fellowshipPostId",
        "testimonyId",
        "groupPostId",
        "departmentPostId"
    ) = 1
);
