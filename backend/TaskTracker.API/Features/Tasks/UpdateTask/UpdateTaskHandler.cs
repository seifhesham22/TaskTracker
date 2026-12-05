using TaskTracker.API.Data;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Tasks;

namespace TaskTracker.API.Features.Tasks.UpdateTask
{
    public class UpdateTaskHandler(ApplicationDbContext db, ITaskLookupService tasks, ITaskNotifier notifier)
    {
        public Task<TaskNode> HandleAsync(UpdateTaskInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => UpdateAsync(input, userId, ct));

        private async Task<TaskNode> UpdateAsync(UpdateTaskInput input, Guid userId, CancellationToken ct)
        {
            var (task, role) = await tasks.GetAsync(input.TaskId, userId, ct);
            role.EnsureCanEdit("Only writers and owners of the project can edit tasks.");
            task.Project.EnsureNotArchived();

            var before = task.Fields();

            if (input.Title.HasValue)
                task.Rename(input.Title.Value ?? string.Empty);

            if (input.Description.HasValue)
                task.SetDescription(input.Description.Value);

            if (input.Priority.HasValue)
                task.Priority = input.Priority.Value;

            if (input.StartDate.HasValue && input.DueDate.HasValue)
                task.Reschedule(input.StartDate.Value, input.DueDate.Value);
            else if (input.StartDate.HasValue)
                task.SetStartDate(input.StartDate.Value);
            else if (input.DueDate.HasValue)
                task.SetDueDate(input.DueDate.Value);

            if (input.StoryPoints.HasValue)
                task.SetStoryPoints(input.StoryPoints.Value);

            if (task.RecordEdit(before, userId))
            {
                if (task.StartDate != before.StartDate || task.DueDate != before.DueDate)
                    await notifier.TaskDatesChangedAsync(task, before.StartDate, before.DueDate, userId, ct);

                task.Project.Touch();
            }

            await db.SaveChangesAsync(ct);

            return new TaskNode(task, task.Project.Key);
        }
    }
}
