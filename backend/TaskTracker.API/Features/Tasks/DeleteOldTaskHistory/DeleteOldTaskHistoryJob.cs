using Microsoft.EntityFrameworkCore;
using Quartz;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Features.Tasks.DeleteOldTaskHistory
{
    public class DeleteOldTaskHistoryJob(IDbContextFactory<ApplicationDbContext> _db, ILogger<DeleteOldTaskHistoryJob> logger) : IJob
    {
        public const int BatchSize = 5000;
        public const string Schedule = "0 0 3 * * ?";
        public static readonly JobKey Key = new(nameof(DeleteOldTaskHistoryJob));
        public static readonly TriggerKey Trigger = new(nameof(DeleteOldTaskHistoryJob));

        public async ValueTask Execute(IJobExecutionContext context, CancellationToken ct)
        {
            var deleted = await DeleteOldEntriesAsync(BatchSize, ct);
            logger.LogInformation(
                "Deleted {Count} task history entries older than {Days} days.", deleted, TaskHistoryEntry.RetentionDays);
        }

        public async Task<int> DeleteOldEntriesAsync(int batchSize, CancellationToken ct)
        {
            await using var db = await _db.CreateDbContextAsync(ct);
            var total = 0;
            int deleted;

            do
            {
                deleted = await db.taskHistory
                    .IgnoreQueryFilters()
                    .Where(e => e.CreatedAt < DateTime.UtcNow.AddDays(-TaskHistoryEntry.RetentionDays))
                    .OrderBy(e => e.CreatedAt)
                    .Take(batchSize)
                    .ExecuteDeleteAsync(ct);
                total += deleted;
            }
            while (deleted == batchSize);

            return total;
        }
    }
}
