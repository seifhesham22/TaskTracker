using System.Data;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Forecasting;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Exceptions;

namespace TaskTracker.API.Features.Projects.GetProjectSummary
{
    public class GetProjectForecastHandler(IDbContextFactory<ApplicationDbContext> _db, TimeProvider time)
    {
        public async Task<ProjectForecastNode> HandleAsync(Guid projectId, DateTimeOffset? today, CancellationToken ct)
        {
            await using var db = await _db.CreateDbContextAsync(ct);
            await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);

            var projectKey = await db.projects
                .Where(p => p.Id == projectId)
                .Select(p => p.Key)
                .SingleOrDefaultAsync(ct)
                ?? throw new NotFoundException($"Project '{projectId}' was not found.");

            var tasks = await db.Set<TaskItem>()
                .AsNoTracking()
                .Where(t => t.ProjectId == projectId
                    && !t.Board.IsDeleted
                    && (t.Column.Category == ColumnCategory.Backlog
                        || t.Column.Category == ColumnCategory.ToDo
                        || t.Column.Category == ColumnCategory.InProgress))
                .OrderBy(t => t.Rank)
                .ThenBy(t => t.Id)
                .Select(t => new { Task = t, t.Column.Category })
                .ToListAsync(ct);

            var dependencies = await db.taskDependencies
                .AsNoTracking()
                .Where(d => d.BlockedTask.ProjectId == projectId)
                .Select(d => new ForecastDependency(d.BlockingTaskId, d.BlockedTaskId))
                .ToListAsync(ct);

            var forecast = ForecastCalculator.Calculate(
                tasks.Select(t => new ForecastTask(t.Task.Id, t.Category, t.Task.StartDate, t.Task.DueDate)).ToList(),
                dependencies,
                CalendarDay.Of(today ?? time.GetUtcNow()));

            var nodes = tasks.ToDictionary(t => t.Task.Id, t => new TaskNode(t.Task, projectKey));

            return new ProjectForecastNode(
                forecast.Status,
                forecast.PlannedFinishDate,
                forecast.FinishTaskId is Guid finishTaskId ? nodes[finishTaskId] : null,
                forecast.RemainingTaskCount,
                forecast.IncompleteReason,
                forecast.Warnings,
                forecast.MissingDueDateTaskIds.Select(taskId => nodes[taskId]).ToList(),
                forecast.OverdueTaskIds.Select(taskId => nodes[taskId]).ToList(),
                forecast.DependencyConflicts
                    .Select(c => new ForecastDependencyConflictNode(nodes[c.BlockingTaskId], nodes[c.BlockedTaskId], c.OverlapDays))
                    .ToList());
        }
    }
}
