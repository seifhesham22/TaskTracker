using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Sprints.CloseSprint
{
    public class CloseSprintHandler(ApplicationDbContext db, IProjectMembershipService membership)
    {
        public Task<SprintNode> HandleAsync(CloseSprintInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => CloseAsync(input, userId, ct));

        private async Task<SprintNode> CloseAsync(CloseSprintInput input, Guid userId, CancellationToken ct)
        {
            var notFound = $"Sprint '{input.SprintId}' was not found.";

            var sprint = await db.sprints
                .Include(s => s.Project)
                .FirstOrDefaultAsync(s => s.Id == input.SprintId, ct)
                ?? throw new NotFoundException(notFound);

            (await membership.GetRoleAsync(sprint.ProjectId, userId, ct))
                .EnsureCanRead(notFound)
                .EnsureIsOwner("Only the owner of the project can close sprints.");

            sprint.Project.EnsureNotArchived();

            var tasks = await db.Set<TaskItem>()
                .Include(t => t.Column)
                .Where(t => t.SprintId == sprint.Id && !t.Board.IsDeleted)
                .ToListAsync(ct);

            sprint.Close(userId, tasks);
            sprint.Project.Touch();
            await db.SaveChangesAsync(ct);

            return new SprintNode(sprint);
        }
    }
}
