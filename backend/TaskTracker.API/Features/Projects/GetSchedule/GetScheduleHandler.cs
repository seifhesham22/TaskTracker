using System.Data;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Projects.GetSchedule
{
    public class GetScheduleHandler(IDbContextFactory<ApplicationDbContext> _db, IProjectMembershipService membership)
    {
        public async Task<ProjectScheduleNode> HandleAsync(Guid projectId, Guid userId, CancellationToken ct)
        {
            (await membership.GetRoleAsync(projectId, userId, ct))
                .EnsureCanRead($"Project '{projectId}' was not found.");

            await using var db = await _db.CreateDbContextAsync(ct);
            await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);

            var projectKey = await db.projects
                .Where(p => p.Id == projectId)
                .Select(p => p.Key)
                .SingleAsync(ct);

            var tasks = await db.Set<TaskItem>()
                .AsNoTracking()
                .Where(t => t.ProjectId == projectId && !t.Board.IsDeleted)
                .OrderBy(t => t.Rank)
                .ThenBy(t => t.Id)
                .ToListAsync(ct);

            var dependencies = await db.taskDependencies
                .AsNoTracking()
                .Where(d => d.BlockingTask.ProjectId == projectId
                    && d.BlockedTask.ProjectId == projectId
                    && !d.BlockingTask.Board.IsDeleted
                    && !d.BlockedTask.Board.IsDeleted)
                .OrderBy(d => d.BlockingTask.Rank)
                .ThenBy(d => d.BlockingTaskId)
                .ThenBy(d => d.BlockedTask.Rank)
                .ThenBy(d => d.BlockedTaskId)
                .Select(d => new ScheduleDependencyNode(d.BlockingTaskId, d.BlockedTaskId))
                .ToListAsync(ct);

            return new ProjectScheduleNode(
                projectId,
                tasks.Select(t => new TaskNode(t, projectKey)).ToList(),
                dependencies);
        }
    }
}
