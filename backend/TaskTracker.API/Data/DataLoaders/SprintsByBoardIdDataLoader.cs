using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Features.Sprints.Nodes;

namespace TaskTracker.API.Data.DataLoaders
{
    public class SprintsByBoardIdDataLoader(
        IDbContextFactory<ApplicationDbContext> _db,
        IBatchScheduler scheduler,
        DataLoaderOptions options) : GroupedDataLoader<Guid, SprintNode>(scheduler, options)
    {
        protected override async Task<ILookup<Guid, SprintNode>> LoadGroupedBatchAsync(
            IReadOnlyList<Guid> keys,
            CancellationToken cancellationToken)
        {
            await using var db = await _db.CreateDbContextAsync(cancellationToken);

            var sprints = await db.sprints
                .AsNoTracking()
                .Where(x => keys.Contains(x.BoardId))
                .OrderBy(x => x.StartDate)
                .ThenBy(x => x.EndDate)
                .ThenBy(x => x.Id)
                .ToListAsync(cancellationToken);

            return sprints.ToLookup(x => x.BoardId, x => new SprintNode(x));
        }
    }
}
