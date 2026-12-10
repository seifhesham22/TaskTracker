using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Quartz;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks.DeleteOldTaskHistory;
using TaskTracker.API.Features.Tasks.GetTaskHistory;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Tasks;

[Collection(nameof(PostgresCollection))]
public class DeleteOldTaskHistoryJobTests(PostgresFixture database)
{
    private static readonly TimeSpan Retention = TimeSpan.FromDays(TaskHistoryEntry.RetentionDays);

    [Fact]
    public async Task Deletes_the_entries_older_than_90_days_with_their_changes_and_keeps_the_others()
    {
        var (project, taskId) = await GivenTaskAsync();
        var veryOld = await InsertEntryAsync(taskId, project.MemberId, TimeSpan.FromDays(400));
        var old = await InsertEntryAsync(taskId, project.MemberId, Retention.Add(TimeSpan.FromHours(1)));
        var almostOld = await InsertEntryAsync(taskId, project.MemberId, Retention.Subtract(TimeSpan.FromHours(1)));
        var recent = await InsertEntryAsync(taskId, project.MemberId, TimeSpan.Zero);

        var deleted = await RunAsync();

        Assert.True(deleted >= 2, $"Deleted {deleted}.");
        Assert.Equal(new[] { almostOld, recent }.Order(), await EntryIdsAsync(taskId));
        await using (var db = database.CreateDbContext())
            Assert.False(await db.taskFieldChanges.IgnoreQueryFilters().AnyAsync(c => c.EntryId == veryOld || c.EntryId == old));
        var page = await new GetTaskHistoryHandler(database, new ProjectMembershipService(database))
            .HandleAsync(taskId, project.MemberId, 1, 20, CancellationToken.None);
        Assert.Equal(2, page.TotalCount);
        Assert.Equal(new[] { recent, almostOld }, page.Items.Select(e => e.Id));
    }

    [Fact]
    public async Task Deletes_the_old_history_of_a_deleted_subtask_too()
    {
        var (project, taskId) = await GivenTaskAsync();
        var old = await InsertEntryAsync(taskId, project.MemberId, Retention.Add(TimeSpan.FromDays(1)));
        var recent = await InsertEntryAsync(taskId, project.MemberId, TimeSpan.Zero);
        await using (var db = database.CreateDbContext())
            await db.Set<TaskItem>().Where(t => t.Id == taskId).ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));

        await RunAsync();

        Assert.Equal(new[] { recent }, await EntryIdsAsync(taskId));
        Assert.DoesNotContain(old, await EntryIdsAsync(taskId));
    }

    [Fact]
    public async Task Keeps_deleting_in_batches_until_no_old_entry_is_left()
    {
        var (project, taskId) = await GivenTaskAsync();
        for (var day = 1; day <= 5; day++)
            await InsertEntryAsync(taskId, project.MemberId, Retention.Add(TimeSpan.FromDays(day)));

        var deleted = await RunAsync(batchSize: 2);

        Assert.True(deleted >= 5, $"Deleted {deleted}.");
        Assert.Empty(await EntryIdsAsync(taskId));
    }

    [Fact]
    public async Task Running_again_right_after_deletes_nothing()
    {
        var (project, taskId) = await GivenTaskAsync();
        await InsertEntryAsync(taskId, project.MemberId, Retention.Add(TimeSpan.FromDays(1)));
        await InsertEntryAsync(taskId, project.MemberId, TimeSpan.Zero);
        await RunAsync();

        var deleted = await RunAsync();

        Assert.Equal(0, deleted);
        Assert.Single(await EntryIdsAsync(taskId));
    }

    [Fact]
    public async Task The_scheduler_runs_the_job_every_night_at_3_UTC_one_run_at_a_time()
    {
        var (project, taskId) = await GivenTaskAsync();
        var old = await InsertEntryAsync(taskId, project.MemberId, Retention.Add(TimeSpan.FromDays(1)));
        using var app = TestApp.Create(database.ConnectionString);
        var scheduler = await app.Services.GetRequiredService<ISchedulerFactory>().GetScheduler();

        var trigger = Assert.IsAssignableFrom<ICronTrigger>(await scheduler.GetTrigger(DeleteOldTaskHistoryJob.Trigger));
        var job = await scheduler.GetJobDetail(DeleteOldTaskHistoryJob.Key);

        Assert.Equal("0 0 3 * * ?", trigger.CronExpressionString);
        Assert.Equal(TimeZoneInfo.Utc, trigger.TimeZone);
        Assert.Equal(DeleteOldTaskHistoryJob.Key, trigger.JobKey);
        Assert.NotNull(job);
        Assert.Equal(typeof(DeleteOldTaskHistoryJob), job.JobType);
        Assert.True(job.ConcurrentExecutionDisallowed);

        await scheduler.TriggerJob(DeleteOldTaskHistoryJob.Key, new JobDataMap());

        var deadline = DateTime.UtcNow.AddSeconds(15);
        while ((await EntryIdsAsync(taskId)).Contains(old) && DateTime.UtcNow < deadline)
            await Task.Delay(100);
        Assert.DoesNotContain(old, await EntryIdsAsync(taskId));
    }

    private Task<int> RunAsync(int batchSize = DeleteOldTaskHistoryJob.BatchSize) =>
        new DeleteOldTaskHistoryJob(database, NullLogger<DeleteOldTaskHistoryJob>.Instance)
            .DeleteOldEntriesAsync(batchSize, CancellationToken.None);

    private async Task<List<Guid>> EntryIdsAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        return await db.taskHistory.IgnoreQueryFilters().Where(e => e.TaskId == taskId).Select(e => e.Id).OrderBy(id => id).ToListAsync();
    }

    private async Task<(TestProject Project, Guid TaskId)> GivenTaskAsync()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        var task = new TaskItem(project.ProjectId, project.BoardId, project.BacklogColumnId, "Login page", "V");
        db.Add(task);
        await db.SaveChangesAsync();
        return (project, task.Id);
    }

    private async Task<Guid> InsertEntryAsync(Guid taskId, Guid actorId, TimeSpan age)
    {
        await using var db = database.CreateDbContext();
        var entryId = Guid.CreateVersion7();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO task_history ("Id", "TaskId", "ActorId", "CreatedAt") VALUES ({entryId}, {taskId}, {actorId}, now() - {age});
            INSERT INTO task_field_changes ("Id", "EntryId", "Field", "OldValue", "NewValue", "CreatedAt")
            VALUES ({Guid.NewGuid()}, {entryId}, {nameof(TaskHistoryField.Title)}, 'Old title', 'New title', now() - {age});
            """);
        return entryId;
    }
}
