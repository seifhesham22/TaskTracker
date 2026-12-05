using System.Data;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Features.Users.Nodes;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetTaskHistory
{
    public class GetTaskHistoryHandler(IDbContextFactory<ApplicationDbContext> _db, IProjectMembershipService membership)
    {
        public async Task<TaskHistoryPage> HandleAsync(Guid taskId, Guid userId, int page, int pageSize, CancellationToken ct)
        {
            Paging.EnsureValid(page, pageSize);

            (await membership.GetRoleOnTaskAsync(taskId, userId, ct)).EnsureCanRead($"Task '{taskId}' was not found.");

            await using var db = await _db.CreateDbContextAsync(ct);
            await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);

            var entries = db.taskHistory.AsNoTracking().Where(e => e.TaskId == taskId);
            var totalCount = await entries.CountAsync(ct);
            var skip = Paging.Skip(page, pageSize);

            if (skip >= totalCount)
                return new TaskHistoryPage([], totalCount, page, pageSize);

            var rows = await entries
                .OrderByDescending(e => e.CreatedAt).ThenByDescending(e => e.Id)
                .Skip((int)skip)
                .Take(pageSize)
                .Select(e => new
                {
                    e.Id,
                    e.TaskId,
                    e.CreatedAt,
                    Actor = e.Actor == null ? null : new UserNode(e.Actor.Id, e.Actor.Email!),
                    Changes = e.Changes
                        .Select(c => new TaskFieldChangeNode(
                            c.Field,
                            c.OldValue,
                            c.NewValue,
                            c.Assignee == null ? null : new UserNode(c.Assignee.Id, c.Assignee.Email!)))
                        .ToList()
                })
                .ToListAsync(ct);

            var items = rows
                .Select(r => new TaskHistoryEntryNode(r.Id, r.TaskId, r.CreatedAt, r.Actor, r.Changes.OrderBy(c => c.Field).ToList()))
                .ToList();

            return new TaskHistoryPage(items, totalCount, page, pageSize);
        }
    }
}
