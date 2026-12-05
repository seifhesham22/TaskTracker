using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Users.Nodes;

namespace TaskTracker.API.Features.Tasks.GetTaskHistory
{
    [GraphQLName("TaskFieldChange")]
    public sealed record TaskFieldChangeNode(TaskHistoryField Field, string? OldValue, string? NewValue, UserNode? Assignee);
}
