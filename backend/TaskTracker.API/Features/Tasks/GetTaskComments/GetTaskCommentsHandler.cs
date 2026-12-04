using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetTaskComments
{
    public class GetTaskCommentsHandler(IDbContextFactory<ApplicationDbContext> _db, IProjectMembershipService membership)
    {
        public async Task<TaskCommentPage> HandleAsync(Guid taskId, Guid userId, int page, int pageSize, CancellationToken ct)
        {
            Paging.EnsureValid(page, pageSize);

            await using var db = await _db.CreateDbContextAsync(ct);

            var projectId = await db.Set<TaskItem>()
                .Where(t => t.Id == taskId)
                .Select(t => (Guid?)t.ProjectId)
                .FirstOrDefaultAsync(ct);
            var role = projectId is Guid id ? await membership.GetRoleAsync(id, userId, ct) : null;

            role.EnsureCanRead($"Task '{taskId}' was not found.");

            var comments = db.taskComments.AsNoTracking().Where(c => c.TaskId == taskId);
            var totalCount = await comments.CountAsync(ct);
            var skip = Paging.Skip(page, pageSize);

            if (skip >= totalCount)
                return new TaskCommentPage([], totalCount, page, pageSize);

            var items = await comments
                .InOrder()
                .Skip((int)skip)
                .Take(pageSize)
                .ToNodes()
                .ToListAsync(ct);

            return new TaskCommentPage(items, totalCount, page, pageSize);
        }
    }
}
