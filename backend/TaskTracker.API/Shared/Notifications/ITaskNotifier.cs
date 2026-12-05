using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Shared.Notifications
{
    public interface ITaskNotifier
    {
        Task TaskAssignedAsync(TaskItem task, Guid assigneeId, Guid actorId, CancellationToken ct);

        Task TaskUnassignedAsync(TaskItem task, Guid assigneeId, Guid actorId, CancellationToken ct);

        Task TaskStatusChangedAsync(TaskItem task, ColumnCategory from, ColumnCategory to, Guid actorId, CancellationToken ct);

        Task TaskDatesChangedAsync(
            TaskItem task, DateTime? oldStartDate, DateTime? oldDueDate, Guid actorId, CancellationToken ct);
    }
}
