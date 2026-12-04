using TaskTracker.API.Features.Users.Nodes;

namespace TaskTracker.API.Features.Tasks.GetTaskComments
{
    [GraphQLName("TaskComment")]
    public sealed record TaskCommentNode(Guid Id, Guid TaskId, string Body, DateTime CreatedAt, UserNode Author);
}
