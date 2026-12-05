using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Shared.Notifications
{
    public class TaskNotifier(ApplicationDbContext db) : ITaskNotifier
    {
        public Task TaskAssignedAsync(TaskItem task, Guid assigneeId, Guid actorId, CancellationToken ct) =>
            AddAsync(task, NotificationType.TaskAssigned, actorId, [assigneeId], ct);

        public Task TaskUnassignedAsync(TaskItem task, Guid assigneeId, Guid actorId, CancellationToken ct) =>
            AddAsync(task, NotificationType.TaskUnassigned, actorId, [assigneeId], ct);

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
            await AddAsync(task, type, actorId, assigneesOfBlockedTasks, ct);
        }

        private async Task AddAsync(
            TaskItem task, NotificationType type, Guid actorId, IReadOnlyList<Guid> candidates, CancellationToken ct)
        {
            var others = candidates.Where(id => id != actorId).Distinct().ToList();

            if (others.Count == 0)
                return;

            var members = await db.projectMembers
                .Where(m => m.ProjectId == task.ProjectId && others.Contains(m.UserId))
                .Select(m => m.UserId)
                .ToListAsync(ct);

            var notificationEvent = new NotificationEvent(task.ProjectId, type, task.Id, actorId);

            foreach (var recipientId in others.Where(members.Contains))
                notificationEvent.Notify(recipientId);

            if (notificationEvent.Notifications.Count > 0)
                db.notificationEvents.Add(notificationEvent);
        }
    }
}
