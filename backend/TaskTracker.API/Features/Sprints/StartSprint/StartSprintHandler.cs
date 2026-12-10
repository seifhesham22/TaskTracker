using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Sprints.StartSprint
{
    public class StartSprintHandler(ApplicationDbContext db, IProjectMembershipService membership)
    {
        public Task<SprintNode> HandleAsync(StartSprintInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => StartAsync(input, userId, ct));

        private async Task<SprintNode> StartAsync(StartSprintInput input, Guid userId, CancellationToken ct)
        {
            var notFound = $"Sprint '{input.SprintId}' was not found.";

            var sprint = await db.sprints
                .Include(s => s.Project)
                .FirstOrDefaultAsync(s => s.Id == input.SprintId, ct)
                ?? throw new NotFoundException(notFound);

            (await membership.GetRoleAsync(sprint.ProjectId, userId, ct))
                .EnsureCanRead(notFound)
                .EnsureIsOwner("Only the owner of the project can start sprints.");

            sprint.Project.EnsureNotArchived();

            var activeSprint = await db.sprints
                .FirstOrDefaultAsync(s => s.BoardId == sprint.BoardId && s.Id != sprint.Id
                    && s.StartDate != null && s.ClosedAt == null, ct);

            sprint.Start(activeSprint);
            sprint.Project.Touch();
            await db.SaveChangesAsync(ct);

            return new SprintNode(sprint);
        }
    }
}
