using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Shared.Notifications
{
    public class TaskNotifier(ApplicationDbContext db) : ITaskNotifier
    {
        public Task TaskAssignedAsync(TaskItem task, Guid assigneeId, Guid actorId, CancellationToken ct) =>
            AddAsync(NewEvent(task, NotificationType.TaskAssigned, actorId), [assigneeId], ct);

        public Task TaskUnassignedAsync(TaskItem task, Guid assigneeId, Guid actorId, CancellationToken ct) =>
            AddAsync(NewEvent(task, NotificationType.TaskUnassigned, actorId), [assigneeId], ct);

        public async Task TaskStatusChangedAsync(
            TaskItem task, ColumnCategory from, ColumnCategory to, Guid actorId, CancellationToken ct)
        {
            var wasDone = from == ColumnCategory.Done;
            var isDone = to == ColumnCategory.Done;

            if (wasDone == isDone)
                return;

            var assigneesOfBlockedTasks = await db.taskDependencies
                .Where(d => d.BlockingTaskId == task.Id
                    && !d.BlockedTask.Board.IsDeleted
                    && d.BlockedTask.Column.Category != ColumnCategory.Done
                    && d.BlockedTask.Column.Category != ColumnCategory.Cancelled)
                .SelectMany(d => d.BlockedTask.Assignees.Select(a => a.UserId))
                .Distinct()
                .ToListAsync(ct);

            var type = isDone ? NotificationType.BlockingTaskDone : NotificationType.BlockingTaskReopened;
            await AddAsync(NewEvent(task, type, actorId), assigneesOfBlockedTasks, ct);
        }

        public async Task TaskDatesChangedAsync(
            TaskItem task, DateTime? oldStartDate, DateTime? oldDueDate, Guid actorId, CancellationToken ct)
        {
            var notificationEvent = NewEvent(task, NotificationType.TaskDatesChanged, actorId);
            notificationEvent.RecordDateChange(TaskDateField.StartDate, oldStartDate, task.StartDate);
            notificationEvent.RecordDateChange(TaskDateField.DueDate, oldDueDate, task.DueDate);

            if (notificationEvent.DateChanges.Count == 0)
                return;

            var assignees = await db.assignees
                .Where(a => a.TaskId == task.Id)
                .Select(a => a.UserId)
                .ToListAsync(ct);

            await AddAsync(notificationEvent, assignees, ct);
        }

        private static NotificationEvent NewEvent(TaskItem task, NotificationType type, Guid actorId) =>
            new(task.ProjectId, type, task.Id, actorId);

        private async Task AddAsync(NotificationEvent notificationEvent, IReadOnlyList<Guid> candidates, CancellationToken ct)
        {
            var others = candidates.Where(id => id != notificationEvent.ActorId).Distinct().ToList();

            if (others.Count == 0)
                return;

            var members = await db.projectMembers
                .Where(m => m.ProjectId == notificationEvent.ProjectId && others.Contains(m.UserId))
                .Select(m => m.UserId)
                .ToListAsync(ct);

            foreach (var recipientId in others.Where(members.Contains))
                notificationEvent.Notify(recipientId);

            if (notificationEvent.Notifications.Count > 0)
                db.notificationEvents.Add(notificationEvent);
        }
    }
}
