using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Completion;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Dependencies;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;

namespace TaskTracker.API.Features.Tasks.MoveTask
{
    public class MoveTaskHandler(
        ApplicationDbContext db,
        ITaskLookupService tasks,
        ITaskPositionService positions,
        ITaskCompletionGuard completion,
        ITaskBlockerGuard blockers,
        ITaskNotifier notifier)
    {
        public Task<TaskNode> HandleAsync(MoveTaskInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => MoveAsync(input, userId, ct));

        private async Task<TaskNode> MoveAsync(MoveTaskInput input, Guid userId, CancellationToken ct)
        {
            var (task, role) = await tasks.GetAsync(input.TaskId, userId, ct);
            role.EnsureCanEdit("Only writers and owners of the project can move tasks.");
            task.Project.EnsureNotArchived();

            var targetCategory = await db.boardColumns
                .Where(c => c.Id == input.ColumnId && c.BoardId == task.BoardId)
                .Select(c => (ColumnCategory?)c.Category)
                .FirstOrDefaultAsync(ct)
                ?? throw new NotFoundException($"Column '{input.ColumnId}' was not found on board '{task.BoardId}'.");

            if (task.ColumnId != input.ColumnId)
            {
                if (targetCategory.IsActive())
                    await blockers.EnsureNotBlockedAsync(task, task.Project.Key, ct);

                if (targetCategory == ColumnCategory.Done)
                    await completion.EnsureSubtasksAreDoneAsync(task, task.Project.Key, ct);

                var currentCategory = await db.boardColumns
                    .Where(c => c.Id == task.ColumnId)
                    .Select(c => c.Category)
                    .SingleAsync(ct);

                task.MoveTo(input.ColumnId, await positions.GetNextPositionAsync(input.ColumnId, ct));
                task.RecordStatusChange(currentCategory, targetCategory, userId);
                await notifier.TaskStatusChangedAsync(task, currentCategory, targetCategory, userId, ct);
                task.Project.Touch();
                await db.SaveChangesAsync(ct);
            }

            return new TaskNode(task, task.Project.Key);
        }
    }
}
