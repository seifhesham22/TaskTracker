using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Features.Projects.GetWorkload;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Projects.SetWorkloadThreshold
{
    public class SetWorkloadThresholdHandler(
        ApplicationDbContext db,
        IProjectMembershipService membership,
        GetWorkloadHandler workload)
    {
        public async Task<ProjectWorkloadNode> HandleAsync(SetWorkloadThresholdInput input, Guid userId, CancellationToken ct)
        {
            await db.RetryOnConflictAsync(() => SaveAsync(input, userId, ct));

            return await workload.HandleAsync(input.ProjectId, userId, ct);
        }

        private async Task<int> SaveAsync(SetWorkloadThresholdInput input, Guid userId, CancellationToken ct)
        {
            var notFound = $"Project '{input.ProjectId}' was not found.";

            (await membership.GetRoleAsync(input.ProjectId, userId, ct))
                .EnsureCanRead(notFound)
                .EnsureIsOwner("Only the owner of the project can change the workload threshold.");

            var project = await db.projects.FirstOrDefaultAsync(p => p.Id == input.ProjectId, ct)
                ?? throw new NotFoundException(notFound);

            project.EnsureNotArchived();
            project.SetWorkloadThreshold(input.Threshold);
            await db.SaveChangesAsync(ct);

            return project.WorkloadThreshold;
        }
    }
}
