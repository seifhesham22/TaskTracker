using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Projects.GetProjectSummary
{
    public class GetProjectSummaryHandler(IDbContextFactory<ApplicationDbContext> _db, IProjectMembershipService membership)
    {
        public async Task<ProjectSummaryNode> HandleAsync(Guid projectId, Guid userId, CancellationToken ct)
        {
            (await membership.GetRoleAsync(projectId, userId, ct)).EnsureCanRead($"Project '{projectId}' was not found.");

            await using var db = await _db.CreateDbContextAsync(ct);

            var counts = await db.Set<TaskItem>()
                .AsNoTracking()
                .Where(t => t.ProjectId == projectId && !t.Board.IsDeleted)
                .GroupBy(t => t.Column.Category)
                .Select(g => new
                {
                    Status = g.Key,
                    Count = g.Count(),
                    SubtaskCount = g.Count(t => t.ParentTaskId != null)
                })
                .ToDictionaryAsync(x => x.Status, ct);

            var totalCount = counts.Values.Sum(x => x.Count);

            var statuses = Enum.GetValues<ColumnCategory>()
                .Select(status => counts.TryGetValue(status, out var found)
                    ? new StatusCountNode(status, found.Count, found.SubtaskCount, Percent(found.Count, totalCount))
                    : new StatusCountNode(status, 0, 0, 0))
                .ToList();

            return new ProjectSummaryNode(projectId, totalCount, statuses.Sum(s => s.SubtaskCount), statuses);
        }

        private static double Percent(int count, int totalCount) =>
            totalCount == 0 ? 0 : Math.Round(count * 100.0 / totalCount, 2, MidpointRounding.AwayFromZero);
    }
}
