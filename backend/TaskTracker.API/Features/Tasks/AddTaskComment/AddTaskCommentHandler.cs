using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Features.Tasks.GetTaskComments;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Tasks;

namespace TaskTracker.API.Features.Tasks.AddTaskComment
{
    public class AddTaskCommentHandler(ApplicationDbContext db, ITaskLookupService tasks)
    {
        public async Task<TaskCommentNode> HandleAsync(AddTaskCommentInput input, Guid userId, CancellationToken ct)
        {
            var commentId = await db.RetryOnConflictAsync(() => AddAsync(input, userId, ct));

            return await db.taskComments
                .AsNoTracking()
                .Where(c => c.Id == commentId)
                .ToNodes()
                .SingleAsync(ct);
        }

        private async Task<Guid> AddAsync(AddTaskCommentInput input, Guid userId, CancellationToken ct)
        {
            var (task, role) = await tasks.GetAsync(input.TaskId, userId, ct);
            role.EnsureCanEdit("Only writers and owners of the project can comment on tasks.");
            task.Project.EnsureNotArchived();

            var comment = task.AddComment(userId, input.Body);
            task.Project.Touch();
            await db.SaveChangesAsync(ct);

            return comment.Id;
        }
    }
}
