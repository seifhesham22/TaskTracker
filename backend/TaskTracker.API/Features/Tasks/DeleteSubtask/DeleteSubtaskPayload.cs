using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Tasks.DeleteSubtask
{
    public sealed record DeleteSubtaskPayload(Guid DeletedTaskId, TaskNode ParentTask);
}
