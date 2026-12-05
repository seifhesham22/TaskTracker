using TaskTracker.API.Data;

namespace TaskTracker.API.Shared.Membership
{
    public static class ProjectAccessQueries
    {
        public static IQueryable<Guid> ProjectIdsOpenTo(this ApplicationDbContext db, Guid userId) =>
            db.projects
                .Where(p => p.ProjectMembers.Any(m => m.UserId == userId))
                .Select(p => p.Id);
    }
}
