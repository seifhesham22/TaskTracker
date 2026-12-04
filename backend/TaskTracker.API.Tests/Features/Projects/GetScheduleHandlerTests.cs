using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.GetSchedule;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.UpdateTask;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Projects;

[Collection(nameof(PostgresCollection))]
public class GetScheduleHandlerTests(PostgresFixture database)
{
    private static readonly DateTimeOffset November2 = new(2026, 11, 2, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset November5 = new(2026, 11, 5, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset November9 = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Returns_every_task_of_the_project_in_backlog_order_with_its_saved_dates()
    {
        var project = await GivenProjectAsync();
        var planned = await CreateTaskAsync(project, "Planned", start: November2, due: November5);
        var onlyDue = await CreateTaskAsync(project, "Only a due date", due: November9);
        var notScheduled = await CreateTaskAsync(project, "Not scheduled");
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, November2, November2);
        var subtask = await CreateTaskAsync(project, "Subtask", start: November5, due: November9, parentId: planned.Id);

        var schedule = await ScheduleAsync(project);

        Assert.Equal(project.ProjectId, schedule.ProjectId);
        Assert.Equal(new[] { planned.Id, onlyDue.Id, notScheduled.Id, done.Id, subtask.Id }, schedule.Tasks.Select(t => t.Id));
        Assert.Equal(
            new[] { planned.ReadableId, onlyDue.ReadableId, notScheduled.ReadableId, done.ReadableId, subtask.ReadableId },
            schedule.Tasks.Select(t => t.ReadableId));
        Assert.Equal(
            new DateTime?[] { November2.UtcDateTime, null, null, November2.UtcDateTime, November5.UtcDateTime },
            schedule.Tasks.Select(t => t.StartDate));
        Assert.Equal(
            new DateTime?[] { November5.UtcDateTime, November9.UtcDateTime, null, November2.UtcDateTime, November9.UtcDateTime },
            schedule.Tasks.Select(t => t.DueDate));
        Assert.Equal(planned.Id, schedule.Tasks.Single(t => t.Id == subtask.Id).ParentTaskId);
    }

    [Fact]
    public async Task Returns_every_dependency_once_in_backlog_order_of_the_blocking_task()
    {
        var project = await GivenProjectAsync();
        var design = await CreateTaskAsync(project, "Design");
        var api = await CreateTaskAsync(project, "API");
        var screens = await CreateTaskAsync(project, "Screens");
        var release = await CreateTaskAsync(project, "Release");
        await AddDependencyAsync(screens.Id, release.Id);
        await AddDependencyAsync(design.Id, screens.Id);
        await AddDependencyAsync(api.Id, release.Id);
        await AddDependencyAsync(design.Id, api.Id);

        var schedule = await ScheduleAsync(project);

        Assert.Equal(
            new[]
            {
                new ScheduleDependencyNode(design.Id, api.Id),
                new ScheduleDependencyNode(design.Id, screens.Id),
                new ScheduleDependencyNode(api.Id, release.Id),
                new ScheduleDependencyNode(screens.Id, release.Id)
            },
            schedule.Dependencies);
    }

    [Fact]
    public async Task Leaves_out_deleted_tasks_tasks_on_deleted_boards_other_projects_and_their_dependencies()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();
        Guid deletedBoardId, deletedBoardColumn;
        await using (var db = database.CreateDbContext())
            (deletedBoardId, deletedBoardColumn) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var first = await CreateTaskAsync(project, "First");
        var second = await CreateTaskAsync(project, "Second");
        var deleted = await CreateTaskAsync(project, "Deleted");
        var onDeletedBoard = await CreateTaskAsync(project, "On a deleted board", deletedBoardColumn, boardId: deletedBoardId);
        var otherFirst = await CreateTaskAsync(other, "Other first");
        var otherSecond = await CreateTaskAsync(other, "Other second");
        await AddDependencyAsync(first.Id, second.Id);
        await AddDependencyAsync(first.Id, deleted.Id);
        await AddDependencyAsync(onDeletedBoard.Id, second.Id);
        await AddDependencyAsync(otherFirst.Id, otherSecond.Id);
        await using (var db = database.CreateDbContext())
        {
            await db.Set<TaskItem>().Where(t => t.Id == deleted.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));
            await db.boards.Where(b => b.Id == deletedBoardId).ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));
        }

        var schedule = await ScheduleAsync(project);

        Assert.Equal(new[] { first.Id, second.Id }, schedule.Tasks.Select(t => t.Id));
        Assert.Equal(new ScheduleDependencyNode(first.Id, second.Id), Assert.Single(schedule.Dependencies));
    }

    [Fact]
    public async Task A_task_and_dependency_added_while_the_schedule_is_read_never_leave_an_arrow_to_a_missing_task()
    {
        var project = await GivenProjectAsync();
        var first = await CreateTaskAsync(project, "First");
        TaskDto? added = null;
        var factory = new ChangeAfterTheTasksAreRead(database, async () =>
        {
            added = await CreateTaskAsync(project, "Added meanwhile");
            await AddDependencyAsync(first.Id, added.Id);
        });

        var schedule = await new GetScheduleHandler(factory, new ProjectMembershipService(database))
            .HandleAsync(project.ProjectId, project.MemberId, CancellationToken.None);

        Assert.NotNull(added);
        var taskIds = schedule.Tasks.Select(t => t.Id).ToHashSet();
        Assert.All(schedule.Dependencies, d =>
        {
            Assert.Contains(d.BlockingTaskId, taskIds);
            Assert.Contains(d.BlockedTaskId, taskIds);
        });
        Assert.Equal(first.Id, Assert.Single(schedule.Tasks).Id);
        Assert.Empty(schedule.Dependencies);
        var next = await ScheduleAsync(project);
        Assert.Equal(new[] { first.Id, added.Id }, next.Tasks.Select(t => t.Id));
        Assert.Equal(new ScheduleDependencyNode(first.Id, added.Id), Assert.Single(next.Dependencies));
    }

    [Fact]
    public async Task A_project_without_tasks_has_an_empty_schedule()
    {
        var project = await GivenProjectAsync();

        var schedule = await ScheduleAsync(project);

        Assert.Empty(schedule.Tasks);
        Assert.Empty(schedule.Dependencies);
    }

    [Fact]
    public async Task Saved_date_changes_show_up_at_once()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Moving", start: November2, due: November5);

        await using (var db = database.CreateDbContext())
            await new UpdateTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
                .HandleAsync(new UpdateTaskInput(task.Id, StartDate: November5, DueDate: November9), project.MemberId, CancellationToken.None);

        var saved = Assert.Single((await ScheduleAsync(project)).Tasks);
        Assert.Equal(November5.UtcDateTime, saved.StartDate);
        Assert.Equal(November9.UtcDateTime, saved.DueDate);
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Every_member_can_read_the_schedule(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Visible to all members");
        Guid memberId;
        await using (var db = database.CreateDbContext())
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);

        var schedule = await ScheduleAsync(project, memberId);

        Assert.Equal(task.Id, Assert.Single(schedule.Tasks).Id);
    }

    [Fact]
    public async Task Someone_who_is_not_a_member_gets_not_found()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => ScheduleAsync(project, other.MemberId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_project_gets_not_found()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.projects
                .IgnoreQueryFilters()
                .Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => ScheduleAsync(project));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
    }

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
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database)).HandleAsync(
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

    private Task<ProjectScheduleNode> ScheduleAsync(TestProject project, Guid? userId = null) =>
        new GetScheduleHandler(database, new ProjectMembershipService(database))
            .HandleAsync(project.ProjectId, userId ?? project.MemberId, CancellationToken.None);

    private sealed class ChangeAfterTheTasksAreRead(PostgresFixture database, Func<Task> change)
        : IDbContextFactory<ApplicationDbContext>
    {
        public ApplicationDbContext CreateDbContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseNpgsql(database.ConnectionString)
                .AddInterceptors(new RunOnceAfterTheTasksQuery(change))
                .Options);
    }

    private sealed class RunOnceAfterTheTasksQuery(Func<Task> change) : DbCommandInterceptor
    {
        private bool _ran;

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (!_ran && command.CommandText.Contains("FROM tasks") && !command.CommandText.Contains("task_dependencies"))
            {
                _ran = true;
                await change();
            }

            return result;
        }
    }
}
