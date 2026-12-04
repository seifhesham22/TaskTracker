using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ProjectSchedule")]
    public sealed record ProjectScheduleNode(
        Guid ProjectId,
        IReadOnlyList<TaskNode> Tasks,
        IReadOnlyList<ScheduleDependencyNode> Dependencies);
}
