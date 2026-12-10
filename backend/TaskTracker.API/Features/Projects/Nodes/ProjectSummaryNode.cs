using TaskTracker.API.Features.Projects.GetProjectSummary;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ProjectSummary")]
    public sealed record ProjectSummaryNode(
        Guid ProjectId,
        int TotalCount,
        int SubtaskCount,
        IReadOnlyList<StatusCountNode> Statuses)
    {
        public Task<ProjectForecastNode> GetForecastAsync(
            DateTimeOffset? today,
            [Service] GetProjectForecastHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(ProjectId, today, cancellationToken);
    }
}
