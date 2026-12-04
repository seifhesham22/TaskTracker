namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ScheduleDependency")]
    public sealed record ScheduleDependencyNode(Guid BlockingTaskId, Guid BlockedTaskId);
}
