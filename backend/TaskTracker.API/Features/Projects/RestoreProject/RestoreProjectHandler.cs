using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Projects.RestoreProject
{
    public class RestoreProjectHandler(ApplicationDbContext db, IProjectMembershipService membership)
    {
        public Task<ProjectNode> HandleAsync(RestoreProjectInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => RestoreAsync(input, userId, ct));

        private async Task<ProjectNode> RestoreAsync(RestoreProjectInput input, Guid userId, CancellationToken ct)
        {
            var project = await db.projects.FirstOrDefaultAsync(p => p.Id == input.ProjectId, ct);
            var role = project is null ? null : await membership.GetRoleAsync(input.ProjectId, userId, ct);

            role.EnsureCanRead($"Project '{input.ProjectId}' was not found.")
                .EnsureIsOwner("Only the owner of the project can restore it.");

            project!.Restore();
            await db.SaveChangesAsync(ct);

            return new ProjectNode(project, ProjectRole.Owner);
        }
    }
}
