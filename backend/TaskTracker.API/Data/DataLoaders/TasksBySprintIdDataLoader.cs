using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Data.DataLoaders
{
    public class TasksBySprintIdDataLoader(
        IDbContextFactory<ApplicationDbContext> _db,
        IBatchScheduler scheduler,
        DataLoaderOptions options) : GroupedDataLoader<Guid, TaskNode>(scheduler, options)
    {
        protected override async Task<ILookup<Guid, TaskNode>> LoadGroupedBatchAsync(
            IReadOnlyList<Guid> keys,
            CancellationToken cancellationToken)
        {
            await using var db = await _db.CreateDbContextAsync(cancellationToken);

            var rows = await db.Set<TaskItem>()
                .AsNoTracking()
                .Where(t => t.SprintId != null && keys.Contains(t.SprintId.Value) && !t.Board.IsDeleted)
                .OrderBy(t => t.Rank)
                .ThenBy(t => t.Id)
                .Select(t => new { SprintId = t.SprintId!.Value, Task = new TaskNode(t, t.Project.Key) })
                .ToListAsync(cancellationToken);

            return rows.ToLookup(x => x.SprintId, x => x.Task);
        }
    }
}
