using System.Data;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Users.Nodes;
using TaskTracker.API.Shared.Membership;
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

            var openProjectIds = db.ProjectIdsOpenTo(userId);
            var visibleTasks = db.Set<TaskItem>().Where(t => !t.Board.IsDeleted);

            var rows = await notifications
                .LeftJoin(
                    visibleTasks,
                    n => new { n.Event.TaskId, n.Event.ProjectId },
                    t => new { TaskId = t.Id, t.ProjectId },
                    (n, t) => new { n, t })
                .OrderByDescending(x => x.n.CreatedAt).ThenByDescending(x => x.n.Id)
                .Skip((int)skip)
                .Take(pageSize)
                .Select(x => new
                {
                    x.n.Id,
                    x.n.Event.Type,
                    x.n.CreatedAt,
                    CanOpenProject = openProjectIds.Contains(x.n.Event.ProjectId),
                    Actor = x.n.Event.Actor == null ? null : new UserNode(x.n.Event.Actor.Id, x.n.Event.Actor.Email!),
                    Task = x.t == null
                        ? null
                        : new { x.t.Id, x.t.Project.Key, x.t.Number, x.t.Title, x.t.ProjectId, ProjectName = x.t.Project.Name, x.t.BoardId },
                    DateChanges = x.n.Event.DateChanges
                        .Select(c => new NotificationDateChangeNode(c.Field, c.OldDate, c.NewDate))
                        .ToList()
                })
                .ToListAsync(ct);

            var items = rows
                .Select(r => r.CanOpenProject && r.Task is { } task
                    ? new NotificationNode(
                        r.Id,
                        r.Type,
                        r.CreatedAt,
                        r.Actor,
                        new NotificationTaskNode(
                            task.Id, TaskItem.ReadableId(task.Key, task.Number), task.Title, task.ProjectId, task.ProjectName, task.BoardId),
                        r.DateChanges.OrderBy(c => c.Field).ToList())
                    : new NotificationNode(r.Id, r.Type, r.CreatedAt, r.CanOpenProject ? r.Actor : null, null, []))
                .ToList();

            return new NotificationPage(items, totalCount, page, pageSize);
        }
    }
}
