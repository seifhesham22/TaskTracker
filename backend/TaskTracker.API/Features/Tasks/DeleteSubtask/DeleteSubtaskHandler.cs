using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Tasks;

namespace TaskTracker.API.Features.Tasks.DeleteSubtask
{
    public class DeleteSubtaskHandler(ApplicationDbContext db, ITaskLookupService tasks)
    {
        public Task<DeleteSubtaskPayload> HandleAsync(DeleteSubtaskInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => DeleteAsync(input, userId, ct));

        private async Task<DeleteSubtaskPayload> DeleteAsync(DeleteSubtaskInput input, Guid userId, CancellationToken ct)
        {
            var (subtask, role) = await tasks.GetAsync(input.TaskId, userId, ct);
            role.EnsureCanEdit("Only writers and owners of the project can delete subtasks.");
            subtask.Project.EnsureNotArchived();

            var projectKey = subtask.Project.Key;
            var readableId = TaskItem.ReadableId(projectKey, subtask.Number);

            if (subtask.ParentTaskId is not Guid parentId)
                throw new BadUserInputException($"{readableId} is not a subtask. Only subtasks can be deleted.");

            await EnsureHasNoSubtasksAsync(subtask.Id, readableId, projectKey, ct);

            var parent = await db.Set<TaskItem>()
                .AsNoTracking()
                .SingleAsync(t => t.Id == parentId, ct);

            subtask.Delete(userId);
            subtask.Project.Touch();
            await db.SaveChangesAsync(ct);

            return new DeleteSubtaskPayload(subtask.Id, new TaskNode(parent, projectKey));
        }

        private async Task EnsureHasNoSubtasksAsync(Guid taskId, string readableId, string projectKey, CancellationToken ct)
        {
            var subtasks = await db.Set<TaskItem>()
                .AsNoTracking()
                .Where(t => t.ParentTaskId == taskId)
                .OrderBy(t => t.Number)
                .Select(t => new { t.Number, t.Title })
                .ToListAsync(ct);

            if (subtasks.Count == 0)
                return;

            var which = subtasks.Count == 1 ? "a subtask" : $"{subtasks.Count} subtasks";
            var them = subtasks.Count == 1 ? "it" : "them";
            var list = string.Join(", ", subtasks.Select(t => $"{TaskItem.ReadableId(projectKey, t.Number)} ({t.Title})"));

            throw new BadUserInputException($"{readableId} has {which} of its own: {list}. Delete {them} first.");
        }
    }
}
