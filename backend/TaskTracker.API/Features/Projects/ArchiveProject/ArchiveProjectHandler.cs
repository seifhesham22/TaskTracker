using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Projects.ArchiveProject
{
    public class ArchiveProjectHandler(ApplicationDbContext db, IProjectMembershipService membership)
    {
        public Task<ProjectNode> HandleAsync(ArchiveProjectInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => ArchiveAsync(input, userId, ct));

        private async Task<ProjectNode> ArchiveAsync(ArchiveProjectInput input, Guid userId, CancellationToken ct)
        {
            var project = await db.projects.FirstOrDefaultAsync(p => p.Id == input.ProjectId, ct);
            var role = project is null ? null : await membership.GetRoleAsync(input.ProjectId, userId, ct);

            role.EnsureCanRead($"Project '{input.ProjectId}' was not found.")
                .EnsureIsOwner("Only the owner of the project can archive it.");

            project!.Archive();
            await db.SaveChangesAsync(ct);
            await db.Entry(project).ReloadAsync(ct);

            return new ProjectNode(project, ProjectRole.Owner);
        }
    }
}
