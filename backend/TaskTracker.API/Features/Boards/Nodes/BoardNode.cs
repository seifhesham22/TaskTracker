using TaskTracker.API.Data.DataLoaders;
using TaskTracker.API.Features.Sprints.Nodes;

namespace TaskTracker.API.Features.Boards.Nodes
{
    [GraphQLName("Board")]
    public sealed record BoardNode(Guid Id, Guid ProjectId, string Name)
    {
        public async Task<ColumnNode[]> GetColumnsAsync(ColumnsByBoardIdDataLoader loader, CancellationToken ct)
            => await loader.LoadAsync(Id, ct) ?? [];

        public async Task<SprintNode[]> GetSprintsAsync(SprintsByBoardIdDataLoader loader, CancellationToken ct)
            => await loader.LoadAsync(Id, ct) ?? [];
    }
}