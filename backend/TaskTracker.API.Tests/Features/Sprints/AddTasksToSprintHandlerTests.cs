using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Sprints.AddTasksToSprint;
using TaskTracker.API.Features.Sprints.CloseSprint;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Sprints;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Sprints;

[Collection(nameof(PostgresCollection))]
public class AddTasksToSprintHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Puts_the_chosen_tasks_in_the_sprint_and_changes_nothing_else()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var first = await CreateTaskAsync(project, "First");
        var second = await CreateTaskAsync(project, "Second", project.InProgressColumnId);
        var other = await CreateTaskAsync(project, "Other");
        var before = await SavedTasksAsync(project);

        var sprint = await AddAsync(sprintId, project.MemberId, first.Id, second.Id);

        Assert.Equal(sprintId, sprint.Id);
        Assert.Equal(SprintStatus.Planned, sprint.Status);
        var after = await SavedTasksAsync(project);
        Assert.Equal(sprintId, after[first.Id].SprintId);
        Assert.Equal(sprintId, after[second.Id].SprintId);
        Assert.Null(after[other.Id].SprintId);
        Assert.All(after.Values, t =>
        {
            Assert.Equal(before[t.Id].Title, t.Title);
            Assert.Equal(before[t.Id].ColumnId, t.ColumnId);
            Assert.Equal(before[t.Id].Rank, t.Rank);
        });
    }

    [Fact]
    public async Task A_task_sent_twice_or_added_again_stays_in_the_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");

        await AddAsync(sprintId, project.MemberId, task.Id, task.Id);
        await AddAsync(sprintId, project.MemberId, task.Id);

        Assert.Equal(sprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task An_empty_list_is_refused()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => AddAsync(sprintId, project.MemberId));

        Assert.Equal("Choose at least one task.", error.Message);
    }

    [Fact]
    public async Task More_than_100_tasks_at_once_are_refused()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var ids = Enumerable.Range(0, SprintTaskLookupService.MaxTasks + 1).Select(_ => Guid.NewGuid()).ToArray();

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => AddAsync(sprintId, project.MemberId, ids));

        Assert.Equal("You can add or remove at most 100 tasks at once.", error.Message);
    }

    [Fact]
    public async Task A_subtask_is_added_like_any_task()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parentId: parent.Id);

        await AddAsync(sprintId, project.MemberId, subtask.Id);

        var saved = await SavedTasksAsync(project);
        Assert.Equal(sprintId, saved[subtask.Id].SprintId);
        Assert.Null(saved[parent.Id].SprintId);
    }

    [Fact]
    public async Task A_task_on_another_board_of_the_project_is_refused_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        Guid otherBoardId;
        Guid otherColumnId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var here = await CreateTaskAsync(project, "Here");
        var elsewhere = await CreateTaskOnBoardAsync(project, otherBoardId, otherColumnId, "Elsewhere");

        var error = await Assert.ThrowsAsync<DomainException>(() =>
            AddAsync(sprintId, project.MemberId, here.Id, elsewhere.Id));

        Assert.Equal(
            $"{elsewhere.ReadableId} is on another board. A sprint can only have tasks of its own board.", error.Message);
        Assert.All((await SavedTasksAsync(project)).Values, t => Assert.Null(t.SprintId));
    }

    [Fact]
    public async Task A_task_in_another_open_sprint_is_refused_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherSprintId = await GivenSprintAsync(project, "Sprint 2");
        var free = await CreateTaskAsync(project, "Free");
        var taken = await CreateTaskAsync(project, "Taken");
        await AddAsync(otherSprintId, project.MemberId, taken.Id);

        var error = await Assert.ThrowsAsync<DomainException>(() =>
            AddAsync(sprintId, project.MemberId, free.Id, taken.Id));

        Assert.Equal($"{taken.ReadableId} is already in sprint 'Sprint 2'. Remove it from that sprint first.", error.Message);
        var saved = await SavedTasksAsync(project);
        Assert.Null(saved[free.Id].SprintId);
        Assert.Equal(otherSprintId, saved[taken.Id].SprintId);
    }

    [Fact]
    public async Task A_finished_task_left_in_a_closed_sprint_can_be_added_to_a_new_sprint()
    {
        var project = await GivenProjectAsync();
        var closedSprintId = await GivenSprintAsync(project, "Sprint 0");
        var sprintId = await GivenSprintAsync(project);
        var finished = await CreateTaskAsync(project, "Finished", project.DoneColumnId);
        await AddAsync(closedSprintId, project.MemberId, finished.Id);
        await StartAndCloseAsync(closedSprintId, project.MemberId);

        await AddAsync(sprintId, project.MemberId, finished.Id);

        Assert.Equal(sprintId, (await SavedTasksAsync(project))[finished.Id].SprintId);
        await using var db = database.CreateDbContext();
        var result = await db.sprintTaskResults.AsNoTracking().SingleAsync(r => r.SprintId == closedSprintId);
        Assert.Equal(finished.Id, result.TaskId);
        Assert.True(result.Finished);
    }

    [Fact]
    public async Task Tasks_can_be_added_to_an_active_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await using (var db = database.CreateDbContext())
            await TestData.StartSprintAsync(db, sprintId);

        var sprint = await AddAsync(sprintId, project.MemberId, task.Id);

        Assert.Equal(SprintStatus.Active, sprint.Status);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task Tasks_cannot_be_added_to_a_closed_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await StartAndCloseAsync(sprintId, project.MemberId);

        var error = await Assert.ThrowsAsync<DomainException>(() => AddAsync(sprintId, project.MemberId, task.Id));

        Assert.Equal("Sprint 'Sprint 1' is closed, so its tasks can't change.", error.Message);
        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task A_task_of_another_project_of_the_user_is_refused()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherProject = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await TestData.AddMemberAsync(db, otherProject.ProjectId, ProjectRole.Writer, project.MemberId);
        var foreign = await CreateTaskAsync(otherProject, "Foreign");

        var error = await Assert.ThrowsAsync<DomainException>(() => AddAsync(sprintId, project.MemberId, foreign.Id));

        Assert.Equal(
            $"{foreign.ReadableId} is on another board. A sprint can only have tasks of its own board.", error.Message);
        Assert.Null((await SavedTasksAsync(otherProject))[foreign.Id].SprintId);
    }

    [Fact]
    public async Task A_task_of_a_project_the_user_is_not_in_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherProject = await GivenProjectAsync();
        var foreign = await CreateTaskAsync(otherProject, "Foreign");

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(sprintId, project.MemberId, foreign.Id));

        Assert.Equal($"Task '{foreign.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task An_unknown_task_comes_back_as_not_found_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            AddAsync(sprintId, project.MemberId, task.Id, unknownId));

        Assert.Equal($"Task '{unknownId}' was not found.", error.Message);
        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task A_sprint_on_a_deleted_board_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await using (var db = database.CreateDbContext())
            await db.boards.Where(b => b.Id == project.BoardId)
                .ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(sprintId, project.MemberId, task.Id));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_writer_can_add_tasks()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);

        await AddAsync(sprintId, writerId, task.Id);

        Assert.Equal(sprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task A_reader_cannot_add_tasks()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        var readerId = await AddMemberAsync(project, ProjectRole.Reader);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => AddAsync(sprintId, readerId, task.Id));

        Assert.Equal("Only writers and owners of the project can change the tasks of a sprint.", error.Message);
        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task Someone_outside_the_project_does_not_see_the_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(sprintId, outsiderId, task.Id));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task An_unknown_sprint_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Task");
        var sprintId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(sprintId, project.MemberId, task.Id));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_sprint_of_a_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(sprintId, project.MemberId, task.Id));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_failure_while_saving_saves_nothing_at_all()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var first = await CreateTaskAsync(project, "First");
        var second = await CreateTaskAsync(project, "Second");
        var trigger = $"fail_planning_{second.Id:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_sprint_planning() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while planning the sprint.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE UPDATE ON tasks
            FOR EACH ROW WHEN (NEW."Id" = '{second.Id}' AND NEW."SprintId" IS NOT NULL)
            EXECUTE FUNCTION fail_sprint_planning();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON tasks;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => AddAsync(sprintId, project.MemberId, first.Id, second.Id));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        Assert.All((await SavedTasksAsync(project)).Values, t => Assert.Null(t.SprintId));
    }

    [Fact]
    public async Task Two_requests_adding_the_same_task_to_two_sprints_put_it_in_only_one()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherSprintId = await GivenSprintAsync(project, "Sprint 2");
        var task = await CreateTaskAsync(project, "Task");
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM tasks"),
            () => AddAsync(otherSprintId, project.MemberId, task.Id)));

        var error = await Assert.ThrowsAsync<DomainException>(() => AddAsync(db, sprintId, project.MemberId, task.Id));

        Assert.Equal($"{task.ReadableId} is already in sprint 'Sprint 2'. Remove it from that sprint first.", error.Message);
        Assert.Equal(otherSprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task A_sprint_closed_while_tasks_are_being_added_gets_no_new_tasks()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM tasks"),
            () => StartAndCloseAsync(sprintId, project.MemberId)));

        var error = await Assert.ThrowsAsync<DomainException>(() => AddAsync(db, sprintId, project.MemberId, task.Id));

        Assert.Equal("Sprint 'Sprint 1' is closed, so its tasks can't change.", error.Message);
        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
        await using var check = database.CreateDbContext();
        Assert.False(await check.sprintTaskResults.AnyAsync(r => r.SprintId == sprintId));
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task<Guid> GivenSprintAsync(TestProject project, string name = "Sprint 1")
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateSprintAsync(db, project.ProjectId, name);
    }

    private async Task<Guid> AddMemberAsync(TestProject project, ProjectRole role)
    {
        await using var db = database.CreateDbContext();
        return await TestData.AddMemberAsync(db, project.ProjectId, role);
    }

    private async Task<TaskDto> CreateTaskAsync(
        TestProject project, string title, Guid? columnId = null, Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(project.BoardId, columnId, title, null, null, null, null, parentId),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task<TaskDto> CreateTaskOnBoardAsync(TestProject project, Guid boardId, Guid columnId, string title)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(boardId, columnId, title, null, null, null, null),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task<SprintNode> AddAsync(Guid sprintId, Guid userId, params Guid[] taskIds)
    {
        await using var db = database.CreateDbContext();
        return await AddAsync(db, sprintId, userId, taskIds);
    }

    private Task<SprintNode> AddAsync(ApplicationDbContext db, Guid sprintId, Guid userId, params Guid[] taskIds) =>
        new AddTasksToSprintHandler(db, new SprintTaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new AddTasksToSprintInput(sprintId, taskIds), userId, CancellationToken.None);

    private async Task StartAndCloseAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await TestData.StartSprintAsync(db, sprintId);
        await new CloseSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CloseSprintInput(sprintId), userId, CancellationToken.None);
    }

    private async Task<Dictionary<Guid, TaskItem>> SavedTasksAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().AsNoTracking()
            .Where(t => t.ProjectId == project.ProjectId)
            .ToDictionaryAsync(t => t.Id);
    }
}
