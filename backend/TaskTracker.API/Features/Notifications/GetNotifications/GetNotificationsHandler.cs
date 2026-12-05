using System.Data;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Users.Nodes;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Notifications.GetNotifications
{
    public class GetNotificationsHandler(IDbContextFactory<ApplicationDbContext> _db)
    {
        public async Task<NotificationPage> HandleAsync(Guid userId, int page, int pageSize, CancellationToken ct)
        {
            Paging.EnsureValid(page, pageSize);

            await using var db = await _db.CreateDbContextAsync(ct);
            await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);

            var notifications = db.notifications.AsNoTracking().Where(n => n.RecipientId == userId);
            var totalCount = await notifications.CountAsync(ct);
            var skip = Paging.Skip(page, pageSize);

            if (skip >= totalCount)
                return new NotificationPage([], totalCount, page, pageSize);

            var rows = await notifications
                .OrderByDescending(n => n.CreatedAt).ThenByDescending(n => n.Id)
                .Skip((int)skip)
                .Take(pageSize)
                .Select(n => new
                {
                    n.Id,
                    n.Event.Type,
                    n.CreatedAt,
                    n.Event.ProjectId,
                    n.Event.TaskId,
                    Actor = n.Event.Actor == null ? null : new UserNode(n.Event.Actor.Id, n.Event.Actor.Email!)
                })
                .ToListAsync(ct);

            var eventProjectIds = rows.Select(r => r.ProjectId).Distinct().ToList();
            var openProjectIds = await db.projects
                .Where(p => eventProjectIds.Contains(p.Id) && !p.IsDeleted && p.ProjectMembers.Any(m => m.UserId == userId))
                .Select(p => p.Id)
                .ToListAsync(ct);

            var taskIds = rows
                .Where(r => openProjectIds.Contains(r.ProjectId))
                .Select(r => r.TaskId)
                .Distinct()
                .ToList();

            var tasks = await db.Set<TaskItem>()
                .AsNoTracking()
                .Where(t => taskIds.Contains(t.Id)
                    && openProjectIds.Contains(t.ProjectId)
                    && !t.IsDeleted
                    && !t.Board.IsDeleted)
                .Select(t => new { t.Id, t.Project.Key, t.Number, t.Title, t.ProjectId, t.BoardId })
                .ToDictionaryAsync(
                    t => t.Id,
                    t => new NotificationTaskNode(t.Id, TaskItem.ReadableId(t.Key, t.Number), t.Title, t.ProjectId, t.BoardId),
                    ct);

            var items = rows
                .Select(r => openProjectIds.Contains(r.ProjectId)
                    ? new NotificationNode(r.Id, r.Type, r.CreatedAt, r.Actor, tasks.GetValueOrDefault(r.TaskId))
                    : new NotificationNode(r.Id, r.Type, r.CreatedAt, null, null))
                .ToList();

            return new NotificationPage(items, totalCount, page, pageSize);
        }
    }
}
