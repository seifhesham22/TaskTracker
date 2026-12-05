using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Sprints.AddTasksToSprint;
using TaskTracker.API.Features.Sprints.CloseSprint;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Features.Sprints.RemoveTasksFromSprint;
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
public class RemoveTasksFromSprintHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Takes_the_chosen_tasks_out_of_the_sprint_and_changes_nothing_else()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var first = await CreateTaskAsync(project, "First");
        var second = await CreateTaskAsync(project, "Second", project.InProgressColumnId);
        var kept = await CreateTaskAsync(project, "Kept");
        await AddAsync(sprintId, project.MemberId, first.Id, second.Id, kept.Id);
        var before = await SavedTasksAsync(project);

        var sprint = await RemoveAsync(sprintId, project.MemberId, first.Id, second.Id);

        Assert.Equal(sprintId, sprint.Id);
        var after = await SavedTasksAsync(project);
        Assert.Null(after[first.Id].SprintId);
        Assert.Null(after[second.Id].SprintId);
        Assert.Equal(sprintId, after[kept.Id].SprintId);
        Assert.All(after.Values, t =>
        {
            Assert.Equal(before[t.Id].Title, t.Title);
            Assert.Equal(before[t.Id].ColumnId, t.ColumnId);
            Assert.Equal(before[t.Id].Rank, t.Rank);
        });
    }

    [Fact]
    public async Task A_task_that_is_not_in_the_sprint_is_left_alone()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherSprintId = await GivenSprintAsync(project, "Sprint 2");
        var elsewhere = await CreateTaskAsync(project, "Elsewhere");
        var nowhere = await CreateTaskAsync(project, "Nowhere");
        await AddAsync(otherSprintId, project.MemberId, elsewhere.Id);

        await RemoveAsync(sprintId, project.MemberId, elsewhere.Id, nowhere.Id);

        var saved = await SavedTasksAsync(project);
        Assert.Equal(otherSprintId, saved[elsewhere.Id].SprintId);
        Assert.Null(saved[nowhere.Id].SprintId);
    }

    [Fact]
    public async Task An_empty_list_is_refused()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => RemoveAsync(sprintId, project.MemberId));

        Assert.Equal("Choose at least one task.", error.Message);
    }

    [Fact]
    public async Task Tasks_can_be_removed_from_an_active_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await AddAsync(sprintId, project.MemberId, task.Id);
        await using (var db = database.CreateDbContext())
            await TestData.StartSprintAsync(db, sprintId);

        await RemoveAsync(sprintId, project.MemberId, task.Id);

        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task Tasks_cannot_be_removed_from_a_closed_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var finished = await CreateTaskAsync(project, "Finished", project.DoneColumnId);
        await AddAsync(sprintId, project.MemberId, finished.Id);
        await StartAndCloseAsync(sprintId, project.MemberId);

        var error = await Assert.ThrowsAsync<DomainException>(() => RemoveAsync(sprintId, project.MemberId, finished.Id));

        Assert.Equal("Sprint 'Sprint 1' is closed, so its tasks can't change.", error.Message);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[finished.Id].SprintId);
    }

    [Fact]
    public async Task An_unknown_task_comes_back_as_not_found_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await AddAsync(sprintId, project.MemberId, task.Id);
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            RemoveAsync(sprintId, project.MemberId, task.Id, unknownId));

        Assert.Equal($"Task '{unknownId}' was not found.", error.Message);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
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

        var error = await Assert.ThrowsAsync<DomainException>(() => RemoveAsync(sprintId, project.MemberId, foreign.Id));

        Assert.Equal(
            $"{foreign.ReadableId} is on another board. A sprint can only have tasks of its own board.", error.Message);
    }

    [Fact]
    public async Task A_writer_can_remove_tasks()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await AddAsync(sprintId, project.MemberId, task.Id);
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);

        await RemoveAsync(sprintId, writerId, task.Id);

        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task A_reader_cannot_remove_tasks()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await AddAsync(sprintId, project.MemberId, task.Id);
        var readerId = await AddMemberAsync(project, ProjectRole.Reader);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => RemoveAsync(sprintId, readerId, task.Id));

        Assert.Equal("Only writers and owners of the project can change the tasks of a sprint.", error.Message);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task Someone_outside_the_project_does_not_see_the_sprint()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task");
        await AddAsync(sprintId, project.MemberId, task.Id);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => RemoveAsync(sprintId, outsiderId, task.Id));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[task.Id].SprintId);
    }

    [Fact]
    public async Task A_failure_while_saving_saves_nothing_at_all()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var first = await CreateTaskAsync(project, "First");
        var second = await CreateTaskAsync(project, "Second");
        await AddAsync(sprintId, project.MemberId, first.Id, second.Id);
        var trigger = $"fail_removal_{second.Id:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_sprint_removal() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while removing tasks from the sprint.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE UPDATE ON tasks
            FOR EACH ROW WHEN (NEW."Id" = '{second.Id}' AND NEW."SprintId" IS NULL)
            EXECUTE FUNCTION fail_sprint_removal();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON tasks;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => RemoveAsync(sprintId, project.MemberId, first.Id, second.Id));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        Assert.All((await SavedTasksAsync(project)).Values, t => Assert.Equal(sprintId, t.SprintId));
    }

    [Fact]
    public async Task A_sprint_closed_while_tasks_are_being_removed_keeps_its_result()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var finished = await CreateTaskAsync(project, "Finished", project.DoneColumnId);
        await AddAsync(sprintId, project.MemberId, finished.Id);
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM tasks"),
            () => StartAndCloseAsync(sprintId, project.MemberId)));

        var error = await Assert.ThrowsAsync<DomainException>(() => RemoveAsync(db, sprintId, project.MemberId, finished.Id));

        Assert.Equal("Sprint 'Sprint 1' is closed, so its tasks can't change.", error.Message);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[finished.Id].SprintId);
        await using var check = database.CreateDbContext();
        var result = await check.sprintTaskResults.AsNoTracking().SingleAsync(r => r.SprintId == sprintId);
        Assert.Equal(finished.Id, result.TaskId);
        Assert.True(result.Finished);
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

    private async Task<TaskDto> CreateTaskAsync(TestProject project, string title, Guid? columnId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(project.BoardId, columnId, title, null, null, null, null),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task AddAsync(Guid sprintId, Guid userId, params Guid[] taskIds)
    {
        await using var db = database.CreateDbContext();
        await new AddTasksToSprintHandler(db, new SprintTaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new AddTasksToSprintInput(sprintId, taskIds), userId, CancellationToken.None);
    }

    private async Task<SprintNode> RemoveAsync(Guid sprintId, Guid userId, params Guid[] taskIds)
    {
        await using var db = database.CreateDbContext();
        return await RemoveAsync(db, sprintId, userId, taskIds);
    }

    private Task<SprintNode> RemoveAsync(ApplicationDbContext db, Guid sprintId, Guid userId, params Guid[] taskIds) =>
        new RemoveTasksFromSprintHandler(db, new SprintTaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new RemoveTasksFromSprintInput(sprintId, taskIds), userId, CancellationToken.None);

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
