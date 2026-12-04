using TaskTracker.API.Data;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Sprints;

namespace TaskTracker.API.Features.Sprints.RemoveTasksFromSprint
{
    public class RemoveTasksFromSprintHandler(ApplicationDbContext db, ISprintTaskLookupService sprints)
    {
        public Task<SprintNode> HandleAsync(RemoveTasksFromSprintInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => RemoveAsync(input, userId, ct));

        private async Task<SprintNode> RemoveAsync(RemoveTasksFromSprintInput input, Guid userId, CancellationToken ct)
        {
            var (sprint, tasks) = await sprints.GetAsync(input.SprintId, input.TaskIds, userId, ct);

            var changed = false;

            foreach (var task in tasks)
                changed |= sprint.RemoveTask(task);

            if (changed)
            {
                sprint.Project.Touch();
                await db.SaveChangesAsync(ct);
            }

            return new SprintNode(sprint);
        }
    }
}
