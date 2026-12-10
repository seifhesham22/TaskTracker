using TaskTracker.API.Features.Users.Nodes;

namespace TaskTracker.API.Features.Tasks.GetTaskHistory
{
    [GraphQLName("TaskHistoryEntry")]
    public sealed record TaskHistoryEntryNode(
        Guid Id,
        Guid TaskId,
        DateTime CreatedAt,
        UserNode? Actor,
        IReadOnlyList<TaskFieldChangeNode> Changes);
}
