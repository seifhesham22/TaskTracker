using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.GetProjectSummary;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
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
    public async Task A_project_without_tasks_has_no_remaining_work_and_no_estimate()
    {
        var project = await GivenProjectAsync();

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.NoRemainingWork, forecast.Status);
        Assert.Null(forecast.PlannedFinishDate);
        Assert.Null(forecast.FinishTask);
        Assert.Equal(0, forecast.RemainingTaskCount);
        Assert.Null(forecast.IncompleteReason);
        Assert.Empty(forecast.Warnings);
        Assert.Equal(0, forecast.MissingDueDateCount);
        Assert.Equal(0, forecast.OverdueCount);
    }

    [Fact]
    public async Task The_estimate_is_the_latest_due_date_on_every_board_with_subtasks_outside_the_active_sprint()
    {
        var project = await GivenProjectAsync();
        var inSprint = await CreateTaskAsync(project, "In the sprint", start: Day(1), due: Day(10));
        var parent = await CreateTaskAsync(project, "Parent", due: Day(12));
        var subtask = await CreateTaskAsync(project, "Later subtask", due: Day(17), parentId: parent.Id);
        await CreateTaskAsync(project, "Done later", due: Day(30), columnId: project.DoneColumnId);
        Guid otherBoardId, otherColumnId;
        await using (var db = database.CreateDbContext())
        {
            (otherBoardId, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
            await TestData.PutInSprintAsync(db, inSprint.Id, await TestData.CreateSprintAsync(db, project.ProjectId, started: true));
        }
        await CreateTaskAsync(project, "Docs", due: Day(6), boardId: otherBoardId, columnId: otherColumnId);

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(4, forecast.RemainingTaskCount);
        Assert.Equal(Day(17).UtcDateTime, forecast.PlannedFinishDate);
        Assert.Equal(subtask.Id, forecast.FinishTask!.Id);
        Assert.Empty(forecast.Warnings);
    }

    [Fact]
    public async Task Done_deleted_tasks_and_tasks_on_deleted_boards_neither_extend_nor_invalidate_the_estimate()
    {
        var project = await GivenProjectAsync();
        var dated = await CreateTaskAsync(project, "Dated", due: Day(9));
        var parent = await CreateTaskAsync(project, "Parent", start: Day(1), due: Day(2));
        await CreateTaskAsync(project, "Done without dates", columnId: project.DoneColumnId);
        var deletedUndated = await CreateTaskAsync(project, "Deleted without dates", parentId: parent.Id);
        var deletedLater = await CreateTaskAsync(project, "Deleted later", due: Day(30), parentId: parent.Id);
        Guid otherBoardId, otherColumnId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        await CreateTaskAsync(project, "On a deleted board", boardId: otherBoardId, columnId: otherColumnId);
        await DeleteSubtaskAsync(project, deletedUndated.Id);
        await DeleteSubtaskAsync(project, deletedLater.Id);
        await using (var db = database.CreateDbContext())
            await db.boards.Where(b => b.Id == otherBoardId).ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(2, forecast.RemainingTaskCount);
        Assert.Equal(Day(9).UtcDateTime, forecast.PlannedFinishDate);
        Assert.Equal(dated.Id, forecast.FinishTask!.Id);
    }

    [Fact]
    public async Task A_remaining_task_without_a_due_date_makes_it_incomplete_and_a_due_date_alone_is_enough()
    {
        var project = await GivenProjectAsync();
        await CreateTaskAsync(project, "Due only", due: Day(9));
        var startOnly = await CreateTaskAsync(project, "Start only", start: Day(2));
        var none = await CreateTaskAsync(project, "No dates", columnId: project.InProgressColumnId);

        var forecast = await ForecastAsync(project);

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Null(forecast.PlannedFinishDate);
        Assert.Null(forecast.FinishTask);
        Assert.Equal(3, forecast.RemainingTaskCount);
        Assert.Equal(ForecastIncompleteReason.MissingDueDate, forecast.IncompleteReason);
        Assert.Equal(2, forecast.MissingDueDateCount);
        Assert.Equal(new[] { startOnly.Id, none.Id }, forecast.MissingDueDateTasks.Select(t => t.Id));
    }

    [Fact]
    public async Task A_new_date_status_task_or_deleted_subtask_changes_the_next_result()
    {
        var project = await GivenProjectAsync();
        var first = await CreateTaskAsync(project, "First", due: Day(10));
        var second = await CreateTaskAsync(project, "Second", due: Day(15));
        Assert.Equal(Day(15).UtcDateTime, (await ForecastAsync(project)).PlannedFinishDate);

        await UpdateAsync(project, new UpdateTaskInput(second.Id, DueDate: Day(8)));
        Assert.Equal(Day(10).UtcDateTime, (await ForecastAsync(project)).PlannedFinishDate);

        var third = await CreateTaskAsync(project, "Third");
        var incomplete = await ForecastAsync(project);
        Assert.Equal(ForecastStatus.Incomplete, incomplete.Status);
        Assert.Equal(third.Id, Assert.Single(incomplete.MissingDueDateTasks).Id);

        await UpdateAsync(project, new UpdateTaskInput(third.Id, DueDate: Day(20)));
        Assert.Equal(Day(20).UtcDateTime, (await ForecastAsync(project)).PlannedFinishDate);

        await MoveAsync(project, third.Id, project.DoneColumnId);
        Assert.Equal(Day(10).UtcDateTime, (await ForecastAsync(project)).PlannedFinishDate);

        var subtask = await CreateTaskAsync(project, "Subtask", due: Day(25), parentId: first.Id);
        Assert.Equal(Day(25).UtcDateTime, (await ForecastAsync(project)).PlannedFinishDate);

        await DeleteSubtaskAsync(project, subtask.Id);
        var forecast = await ForecastAsync(project);
        Assert.Equal(Day(10).UtcDateTime, forecast.PlannedFinishDate);
        Assert.Equal(2, forecast.RemainingTaskCount);
    }

    [Fact]
    public async Task An_overlapping_dependency_is_a_warning_and_neither_the_saved_dates_nor_the_estimate_move()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design", start: Day(1), due: Day(12));
        var build = await CreateTaskAsync(project, "Build", start: Day(10), due: Day(16));
        await AddDependencyAsync(design.Id, build.Id);

        var forecast = await ForecastAsync(project);

        Assert.Equal(Day(16).UtcDateTime, forecast.PlannedFinishDate);
        Assert.Equal(new[] { ForecastWarning.DependencyConflicts }, forecast.Warnings);
        var conflict = Assert.Single(forecast.DependencyConflicts);
        Assert.Equal(design.Id, conflict.BlockingTask.Id);
        Assert.Equal(build.Id, conflict.BlockedTask.Id);
        Assert.Equal(3, conflict.OverlapDays);
        Assert.Equal(Day(10).UtcDateTime, conflict.BlockedTask.StartDate);
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().AsNoTracking().SingleAsync(t => t.Id == build.Id);
        Assert.Equal(Day(10).UtcDateTime, saved.StartDate);
        Assert.Equal(Day(16).UtcDateTime, saved.DueDate);
    }

    [Fact]
    public async Task A_finished_blocker_or_a_new_start_date_clears_the_conflict()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design", start: Day(1), due: Day(12));
        var build = await CreateTaskAsync(project, "Build", start: Day(10), due: Day(16));
        var test = await CreateTaskAsync(project, "Test", start: Day(12), due: Day(18));
        await AddDependencyAsync(design.Id, build.Id);
        await AddDependencyAsync(design.Id, test.Id);
        Assert.Equal(2, (await ForecastAsync(project)).DependencyConflicts.Count);

        await UpdateAsync(project, new UpdateTaskInput(test.Id, StartDate: Day(13)));
        Assert.Equal(build.Id, Assert.Single((await ForecastAsync(project)).DependencyConflicts).BlockedTask.Id);

        await MoveAsync(project, design.Id, project.DoneColumnId);
        var forecast = await ForecastAsync(project);
        Assert.Empty(forecast.DependencyConflicts);
        Assert.Empty(forecast.Warnings);
    }

    [Fact]
    public async Task Overdue_tasks_follow_the_viewers_today_and_a_past_estimate_is_flagged()
    {
        var project = await GivenProjectAsync();
        var early = await CreateTaskAsync(project, "Due on the 10th", due: Day(10));
        var late = await CreateTaskAsync(project, "Due on the 15th", due: Day(15));

        var onThe12th = await ForecastAsync(project, Day(12));
        var onThe16th = await ForecastAsync(project, Day(16));

        Assert.Equal(Day(15).UtcDateTime, onThe12th.PlannedFinishDate);
        Assert.Equal(new[] { ForecastWarning.OverdueTasks }, onThe12th.Warnings);
        Assert.Equal(1, onThe12th.OverdueCount);
        Assert.Equal(early.Id, Assert.Single(onThe12th.OverdueTasks).Id);
        Assert.Equal(Day(15).UtcDateTime, onThe16th.PlannedFinishDate);
        Assert.Equal(new[] { ForecastWarning.PlannedFinishInPast, ForecastWarning.OverdueTasks }, onThe16th.Warnings);
        Assert.Equal(new[] { early.Id, late.Id }, onThe16th.OverdueTasks.Select(t => t.Id));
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

        Assert.Empty(during.DependencyConflicts);
        Assert.Empty(during.Warnings);
        Assert.Single(after.DependencyConflicts);
        Assert.Equal(during.PlannedFinishDate, after.PlannedFinishDate);
    }

    private static DateTimeOffset Day(int day) => new(2026, 12, day, 0, 0, 0, TimeSpan.Zero);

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

    private async Task DeleteSubtaskAsync(TestProject project, Guid subtaskId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(subtaskId), project.MemberId, CancellationToken.None);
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
