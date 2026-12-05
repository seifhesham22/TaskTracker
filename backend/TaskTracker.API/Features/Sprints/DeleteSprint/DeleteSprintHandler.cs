using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Sprints.DeleteSprint
{
    public class DeleteSprintHandler(ApplicationDbContext db, IProjectMembershipService membership)
    {
        public Task<DeleteSprintPayload> HandleAsync(DeleteSprintInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => DeleteAsync(input, userId, ct));

        private async Task<DeleteSprintPayload> DeleteAsync(DeleteSprintInput input, Guid userId, CancellationToken ct)
        {
            var notFound = $"Sprint '{input.SprintId}' was not found.";

            var sprint = await db.sprints
                .Include(s => s.Project)
                .FirstOrDefaultAsync(s => s.Id == input.SprintId, ct)
                ?? throw new NotFoundException(notFound);

            (await membership.GetRoleAsync(sprint.ProjectId, userId, ct))
                .EnsureCanRead(notFound)
                .EnsureIsOwner("Only the owner of the project can delete sprints.");

            sprint.Project.EnsureNotArchived();

            var tasks = await db.Set<TaskItem>()
                .IgnoreQueryFilters()
                .Where(t => t.SprintId == sprint.Id)
                .ToListAsync(ct);

            sprint.Delete(tasks);
            db.sprints.Remove(sprint);
            sprint.Project.Touch();
            await db.SaveChangesAsync(ct);

            var movedToBacklog = tasks
                .Where(t => !t.IsDeleted)
                .OrderBy(t => t.Rank, StringComparer.Ordinal)
                .ThenBy(t => t.Id)
                .Select(t => new TaskNode(t, sprint.Project.Key))
                .ToList();

            return new DeleteSprintPayload(sprint.Id, movedToBacklog);
        }
    }
}
