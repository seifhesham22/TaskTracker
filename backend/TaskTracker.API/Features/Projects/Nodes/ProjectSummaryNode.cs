namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ProjectSummary")]
    public sealed record ProjectSummaryNode(
        Guid ProjectId,
        int TotalCount,
        int SubtaskCount,
        IReadOnlyList<StatusCountNode> Statuses);
}
