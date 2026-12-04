namespace TaskTracker.API.Features.Tasks.AddTaskComment
{
    public record AddTaskCommentInput(Guid TaskId, string Body);
}
