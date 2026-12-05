using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.GetProjectSummary;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.MoveTask;
using TaskTracker.API.Features.Tasks.UpdateTask;
using TaskTracker.API.Shared.Completion;
using TaskTracker.API.Shared.Dependencies;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Projects;

[Collection(nameof(PostgresCollection))]
public class GetProjectForecastHandlerTests(PostgresFixture database)
{
    private static readonly DateTimeOffset Today = Day(5);

    [Fact]
    public async Task A_project_without_tasks_has_no_open_tasks()
    {
        var project = await GivenProjectAsync();

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.NoOpenTasks, forecast.Status);
        Assert.Null(forecast.FinishDate);
        Assert.Null(forecast.FinishTask);
        Assert.Equal(0, forecast.OpenTaskCount);
    }

    [Fact]
    public async Task Calculates_the_finish_from_the_saved_dates_and_dependencies_of_every_board_subtasks_included()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design", start: Day(1), due: Day(10));
        var build = await CreateTaskAsync(project, "Build", start: Day(8), due: Day(12));
        var subtask = await CreateTaskAsync(project, "Build tests", start: Day(2), due: Day(3), parentId: build.Id);
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var docs = await CreateTaskAsync(project, "Docs", start: Day(4), due: Day(6), boardId: otherBoardId);
        await AddDependencyAsync(design.Id, build.Id);
        await AddDependencyAsync(build.Id, subtask.Id);

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(4, forecast.OpenTaskCount);
        Assert.Equal(Day(17).UtcDateTime, forecast.FinishDate);
        Assert.Equal(subtask.ReadableId, forecast.FinishTask!.ReadableId);
        Assert.Equal(
            new[] { $"{build.ReadableId}|{design.ReadableId}|2026-12-11|2026-12-15", $"{subtask.ReadableId}|{build.ReadableId}|2026-12-16|2026-12-17" },
            forecast.DelayedTasks.Select(Describe));
        Assert.Empty(forecast.MissingDates);
        Assert.Equal(new[] { subtask.ReadableId }, forecast.OverdueTasks.Select(t => t.ReadableId));
        Assert.DoesNotContain(docs.ReadableId, forecast.DelayedTasks.Select(d => d.Task.ReadableId));
    }

    [Fact]
    public async Task Undated_tasks_that_are_done_cancelled_deleted_or_on_a_deleted_board_do_not_count()
    {
        var project = await GivenProjectAsync();
        var dated = await CreateTaskAsync(project, "Dated", start: Day(1), due: Day(9));
        var parent = await CreateTaskAsync(project, "Parent", start: Day(1), due: Day(2));
        await CreateTaskAsync(project, "Done", columnId: project.DoneColumnId);
        var deleted = await CreateTaskAsync(project, "Deleted subtask", parentId: parent.Id);
        Guid otherBoardId, otherColumnId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        await CreateTaskAsync(project, "On a deleted board", boardId: otherBoardId, columnId: otherColumnId);
        await using (var db = database.CreateDbContext())
        {
            await db.boards.Where(b => b.Id == otherBoardId).ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));
            await db.Set<TaskItem>().Where(t => t.Id == deleted.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));
        }

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(2, forecast.OpenTaskCount);
        Assert.Equal(Day(9).UtcDateTime, forecast.FinishDate);
        Assert.Equal(dated.Id, forecast.FinishTask!.Id);
    }

    [Fact]
    public async Task An_open_task_without_dates_makes_the_forecast_incomplete_and_names_it()
    {
        var project = await GivenProjectAsync();
        await CreateTaskAsync(project, "Dated", start: Day(1), due: Day(9));
        var noDue = await CreateTaskAsync(project, "No due date", start: Day(2));
        var none = await CreateTaskAsync(project, "No dates", columnId: project.InProgressColumnId);

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Null(forecast.FinishDate);
        Assert.Null(forecast.FinishTask);
        Assert.Equal(3, forecast.OpenTaskCount);
        Assert.Equal(
            new[] { $"{noDue.ReadableId}:DueDate", $"{none.ReadableId}:StartDate,DueDate" },
            forecast.MissingDates.Select(m => $"{m.Task.ReadableId}:{string.Join(",", m.Missing)}"));
    }

    [Fact]
    public async Task A_date_change_or_a_finished_blocker_updates_the_next_forecast()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design", start: Day(1), due: Day(10));
        var build = await CreateTaskAsync(project, "Build", start: Day(8), due: Day(12));
        await AddDependencyAsync(design.Id, build.Id);
        Assert.Equal(Day(15).UtcDateTime, (await ForecastAsync(project)).FinishDate);

        await UpdateAsync(project, new UpdateTaskInput(design.Id, DueDate: Day(13)));
        Assert.Equal(Day(18).UtcDateTime, (await ForecastAsync(project)).FinishDate);

        await UpdateAsync(project, new UpdateTaskInput(build.Id, DueDate: (DateTimeOffset?)null));
        var incomplete = await ForecastAsync(project);
        Assert.Equal(ForecastStatus.Incomplete, incomplete.Status);
        Assert.Equal(build.Id, Assert.Single(incomplete.MissingDates).Task.Id);

        await UpdateAsync(project, new UpdateTaskInput(build.Id, DueDate: Day(12)));
        await MoveAsync(project, design.Id, project.DoneColumnId);
        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(12).UtcDateTime, forecast.FinishDate);
        Assert.Empty(forecast.DelayedTasks);
        Assert.Equal(1, forecast.OpenTaskCount);
    }

    [Fact]
    public async Task The_forecast_never_changes_the_saved_dates()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design", start: Day(1), due: Day(10));
        var build = await CreateTaskAsync(project, "Build", start: Day(8), due: Day(12));
        await AddDependencyAsync(design.Id, build.Id);

        var delay = Assert.Single((await ForecastAsync(project)).DelayedTasks);

        Assert.Equal(Day(8).UtcDateTime, delay.Task.StartDate);
        Assert.Equal(Day(12).UtcDateTime, delay.Task.DueDate);
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().AsNoTracking().SingleAsync(t => t.Id == build.Id);
        Assert.Equal(Day(8).UtcDateTime, saved.StartDate);
        Assert.Equal(Day(12).UtcDateTime, saved.DueDate);
    }

    [Fact]
    public async Task Today_is_the_day_as_written_and_defaults_to_the_server_day_in_UTC()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Due on the 4th", start: Day(1), due: Day(4));

        var westOfUtc = await ForecastAsync(project, new DateTimeOffset(2026, 12, 4, 23, 0, 0, TimeSpan.FromHours(-8)));
        var eastOfUtc = await ForecastAsync(project, new DateTimeOffset(2026, 12, 5, 1, 0, 0, TimeSpan.FromHours(7)));
        var serverDefault = await new GetProjectForecastHandler(database, new FixedTime(new DateTimeOffset(2026, 12, 4, 23, 59, 0, TimeSpan.Zero)))
            .HandleAsync(project.ProjectId, null, CancellationToken.None);

        Assert.Empty(westOfUtc.OverdueTasks);
        Assert.Equal(task.Id, Assert.Single(eastOfUtc.OverdueTasks).Id);
        Assert.Empty(serverDefault.OverdueTasks);
    }

    [Fact]
    public async Task The_tasks_and_dependencies_are_read_at_one_moment()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design", start: Day(1), due: Day(10));
        var build = await CreateTaskAsync(project, "Build", start: Day(8), due: Day(12));
        var handler = new GetProjectForecastHandler(
            new ChangeAfterTheTasksAreRead(database, () => AddDependencyAsync(design.Id, build.Id)),
            TimeProvider.System);

        var during = await handler.HandleAsync(project.ProjectId, Today, CancellationToken.None);
        var after = await ForecastAsync(project);

        Assert.Equal(Day(12).UtcDateTime, during.FinishDate);
        Assert.Empty(during.DelayedTasks);
        Assert.Equal(Day(15).UtcDateTime, after.FinishDate);
        Assert.Single(after.DelayedTasks);
    }

    private static DateTimeOffset Day(int day) => new(2026, 12, day, 0, 0, 0, TimeSpan.Zero);

    private static string Describe(ForecastDelayNode delay) =>
        $"{delay.Task.ReadableId}|{delay.BlockedBy.ReadableId}|{delay.ProjectedStartDate:yyyy-MM-dd}|{delay.ProjectedDueDate:yyyy-MM-dd}";

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task<TaskDto> CreateTaskAsync(
        TestProject project,
        string title,
        Guid? columnId = null,
        DateTimeOffset? start = null,
        DateTimeOffset? due = null,
        Guid? parentId = null,
        Guid? boardId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(boardId ?? project.BoardId, columnId, title, null, null, null, due, parentId, start),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task AddDependencyAsync(Guid blockingTaskId, Guid blockedTaskId)
    {
        await using var db = database.CreateDbContext();
        db.taskDependencies.Add(new TaskDependency(blockingTaskId, blockedTaskId));
        await db.SaveChangesAsync();
    }

    private async Task UpdateAsync(TestProject project, UpdateTaskInput input)
    {
        await using var db = database.CreateDbContext();
        await new UpdateTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskNotifier(db))
            .HandleAsync(input, project.MemberId, CancellationToken.None);
    }

    private async Task MoveAsync(TestProject project, Guid taskId, Guid columnId)
    {
        await using var db = database.CreateDbContext();
        await new MoveTaskHandler(
                db,
                new TaskLookupService(db, new ProjectMembershipService(database)),
                new TaskPositionService(db),
                new TaskCompletionGuard(db),
                new TaskBlockerGuard(db),
                new TaskNotifier(db))
            .HandleAsync(new MoveTaskInput(taskId, columnId), project.MemberId, CancellationToken.None);
    }

    private Task<ProjectForecastNode> ForecastAsync(TestProject project, DateTimeOffset? today = null) =>
        new GetProjectForecastHandler(database, TimeProvider.System)
            .HandleAsync(project.ProjectId, today ?? Today, CancellationToken.None);

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class ChangeAfterTheTasksAreRead(PostgresFixture database, Func<Task> change)
        : IDbContextFactory<ApplicationDbContext>
    {
        public ApplicationDbContext CreateDbContext() =>
            database.CreateDbContext(new RunOnceAfterQuery(
                sql => sql.Contains("FROM tasks") && !sql.Contains("task_dependencies"),
                change));
    }
}
