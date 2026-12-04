using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Data.DataLoaders
{
    public class SprintResultsBySprintIdDataLoader(
        IDbContextFactory<ApplicationDbContext> _db,
        IBatchScheduler scheduler,
        DataLoaderOptions options) : GroupedDataLoader<Guid, SprintResultTask>(scheduler, options)
    {
        protected override async Task<ILookup<Guid, SprintResultTask>> LoadGroupedBatchAsync(
            IReadOnlyList<Guid> keys,
            CancellationToken cancellationToken)
        {
            await using var db = await _db.CreateDbContextAsync(cancellationToken);

            var rows = await db.sprintTaskResults
                .AsNoTracking()
                .Where(x => keys.Contains(x.SprintId) && !x.Task.Board.IsDeleted)
                .OrderBy(x => x.Task.Rank)
                .ThenBy(x => x.TaskId)
                .Select(x => new { x.SprintId, x.Finished, Task = new TaskNode(x.Task, x.Task.Project.Key) })
                .ToListAsync(cancellationToken);

            return rows.ToLookup(x => x.SprintId, x => new SprintResultTask(x.Finished, x.Task));
        }
    }
}
