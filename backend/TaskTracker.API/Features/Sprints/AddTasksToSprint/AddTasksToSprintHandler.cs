using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Sprints;

namespace TaskTracker.API.Features.Sprints.AddTasksToSprint
{
    public class AddTasksToSprintHandler(ApplicationDbContext db, ISprintTaskLookupService sprints)
    {
        public Task<SprintNode> HandleAsync(AddTasksToSprintInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => AddAsync(input, userId, ct));

        private async Task<SprintNode> AddAsync(AddTasksToSprintInput input, Guid userId, CancellationToken ct)
        {
            var (sprint, tasks) = await sprints.GetAsync(input.SprintId, input.TaskIds, userId, ct);

            var currentSprintIds = tasks
                .Where(t => t.SprintId is not null && t.SprintId != sprint.Id)
                .Select(t => t.SprintId!.Value)
                .Distinct()
                .ToList();

            var currentSprints = await db.sprints
                .Where(s => currentSprintIds.Contains(s.Id))
                .ToDictionaryAsync(s => s.Id, ct);

            var changed = false;

            foreach (var task in tasks)
                changed |= sprint.AddTask(task, task.SprintId is Guid id ? currentSprints.GetValueOrDefault(id) : null);

            if (changed)
            {
                sprint.Project.Touch();
                await db.SaveChangesAsync(ct);
            }

            return new SprintNode(sprint);
        }
    }
}
