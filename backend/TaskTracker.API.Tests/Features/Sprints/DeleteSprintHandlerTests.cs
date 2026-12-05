using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Sprints.AddTasksToSprint;
using TaskTracker.API.Features.Sprints.CloseSprint;
using TaskTracker.API.Features.Sprints.DeleteSprint;
using TaskTracker.API.Features.Sprints.StartSprint;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Sprints;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Sprints;

[Collection(nameof(PostgresCollection))]
public class DeleteSprintHandlerTests(PostgresFixture database)
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Sends_the_tasks_of_a_planned_or_active_sprint_back_to_the_backlog_and_removes_it(bool started)
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherSprintId = await GivenSprintAsync(project, "Sprint 2");
        var first = await CreateTaskAsync(project, "First", project.InProgressColumnId, sprintId);
        var second = await CreateTaskAsync(project, "Second", project.DoneColumnId, sprintId);
        var elsewhere = await CreateTaskAsync(project, "In another sprint", project.BacklogColumnId, otherSprintId);
        var outside = await CreateTaskAsync(project, "In no sprint", project.BacklogColumnId);
        if (started)
            await StartAsync(sprintId, project.MemberId);
        var before = await SavedTasksAsync(project);

        var deleted = await DeleteAsync(sprintId, project.MemberId);

        Assert.Equal(sprintId, deleted.DeletedSprintId);
        Assert.Equal(
            new[] { first.Id, second.Id }.OrderBy(id => before[id].Rank, StringComparer.Ordinal),
            deleted.TasksMovedToBacklog.Select(t => t.Id));
        Assert.All(deleted.TasksMovedToBacklog, t => Assert.Null(t.SprintId));
        Assert.False(await SprintExistsAsync(sprintId));
        Assert.True(await SprintExistsAsync(otherSprintId));
        var after = await SavedTasksAsync(project);
        Assert.Null(after[first.Id].SprintId);
        Assert.Null(after[second.Id].SprintId);
        Assert.Equal(otherSprintId, after[elsewhere.Id].SprintId);
        Assert.Null(after[outside.Id].SprintId);
        Assert.All(after.Values, t =>
        {
            Assert.Equal(before[t.Id].Title, t.Title);
            Assert.Equal(before[t.Id].ColumnId, t.ColumnId);
            Assert.Equal(before[t.Id].Rank, t.Rank);
        });
    }

    [Fact]
    public async Task An_empty_sprint_can_be_deleted()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);

        var deleted = await DeleteAsync(sprintId, project.MemberId);

        Assert.Equal(sprintId, deleted.DeletedSprintId);
        Assert.Empty(deleted.TasksMovedToBacklog);
        Assert.False(await SprintExistsAsync(sprintId));
    }

    [Fact]
    public async Task Another_sprint_can_start_once_the_active_one_is_deleted()
    {
        var project = await GivenProjectAsync();
        var activeId = await GivenSprintAsync(project);
        var nextId = await GivenSprintAsync(project, "Sprint 2");
        await StartAsync(activeId, project.MemberId);

        await DeleteAsync(activeId, project.MemberId);
        await StartAsync(nextId, project.MemberId);

        await using var db = database.CreateDbContext();
        Assert.Equal(SprintStatus.Active, (await db.sprints.AsNoTracking().SingleAsync(s => s.Id == nextId)).Status);
    }

    [Fact]
    public async Task A_deleted_subtask_in_the_sprint_leaves_it_too_but_is_not_returned()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var parent = await CreateTaskAsync(project, "Parent", project.InProgressColumnId, sprintId);
        var subtask = await CreateTaskAsync(project, "Deleted", project.InProgressColumnId, sprintId, parent.Id);
        await DeleteSubtaskAsync(subtask.Id, project.MemberId);

        var deleted = await DeleteAsync(sprintId, project.MemberId);

        Assert.Equal(new[] { parent.Id }, deleted.TasksMovedToBacklog.Select(t => t.Id));
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().IgnoreQueryFilters().SingleAsync(t => t.Id == subtask.Id);
        Assert.Null(saved.SprintId);
        Assert.True(saved.IsDeleted);
    }

    [Fact]
    public async Task A_closed_sprint_cannot_be_deleted_and_keeps_its_tasks_and_results()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, sprintId);
        await StartAsync(sprintId, project.MemberId);
        await CloseAsync(sprintId, project.MemberId);

        var error = await Assert.ThrowsAsync<DomainException>(() => DeleteAsync(sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 1' is closed, so it can't be deleted. A closed sprint keeps its results.", error.Message);
        Assert.True(await SprintExistsAsync(sprintId));
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[done.Id].SprintId);
        await using var db = database.CreateDbContext();
        Assert.True(await db.sprintTaskResults.AnyAsync(r => r.SprintId == sprintId && r.TaskId == done.Id && r.Finished));
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_delete_sprints(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task", project.BacklogColumnId, sprintId);
        Guid memberId;
        await using (var db = database.CreateDbContext())
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => DeleteAsync(sprintId, memberId));

        Assert.Equal("Only the owner of the project can delete sprints.", error.Message);
        await AssertUnchangedAsync(project, sprintId, task.Id);
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task", project.BacklogColumnId, sprintId);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => DeleteAsync(sprintId, outsiderId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
        await AssertUnchangedAsync(project, sprintId, task.Id);
    }

    [Fact]
    public async Task An_unknown_sprint_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => DeleteAsync(unknownId, project.MemberId));

        Assert.Equal($"Sprint '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_sprint_of_a_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => DeleteAsync(sprintId, project.MemberId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
        Assert.True(await SprintExistsAsync(sprintId));
    }

    [Fact]
    public async Task A_failure_while_saving_saves_nothing_at_all()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task", project.BacklogColumnId, sprintId);
        var trigger = $"fail_delete_{sprintId:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_sprint_delete() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while deleting the sprint.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE DELETE ON sprints
            FOR EACH ROW WHEN (OLD."Id" = '{sprintId}')
            EXECUTE FUNCTION fail_sprint_delete();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON sprints;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => DeleteAsync(sprintId, project.MemberId));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        await AssertUnchangedAsync(project, sprintId, task.Id);
    }

    [Fact]
    public async Task A_task_added_while_the_sprint_is_being_deleted_goes_back_to_the_backlog_too()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var first = await CreateTaskAsync(project, "First", project.BacklogColumnId, sprintId);
        var late = await CreateTaskAsync(project, "Added late", project.BacklogColumnId);
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM tasks"),
            () => AddAsync(sprintId, project.MemberId, late.Id)));

        var deleted = await DeleteAsync(db, sprintId, project.MemberId);

        Assert.Equal(new[] { first.Id, late.Id }.Order(), deleted.TasksMovedToBacklog.Select(t => t.Id).Order());
        Assert.False(await SprintExistsAsync(sprintId));
        var after = await SavedTasksAsync(project);
        Assert.Null(after[first.Id].SprintId);
        Assert.Null(after[late.Id].SprintId);
    }

    [Fact]
    public async Task Two_deletes_at_the_same_time_delete_the_sprint_once()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var task = await CreateTaskAsync(project, "Task", project.BacklogColumnId, sprintId);

        var results = await Task.WhenAll(
            TryDeleteAsync(sprintId, project.MemberId),
            TryDeleteAsync(sprintId, project.MemberId));

        Assert.Single(results, r => r is null);
        Assert.Single(results, r => r is NotFoundException);
        Assert.False(await SprintExistsAsync(sprintId));
        Assert.Null((await SavedTasksAsync(project))[task.Id].SprintId);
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

    private async Task<TaskDto> CreateTaskAsync(
        TestProject project, string title, Guid columnId, Guid? sprintId = null, Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        var task = await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(project.BoardId, columnId, title, null, null, null, null, parentId),
            project.MemberId,
            CancellationToken.None);
        if (sprintId is Guid id)
            await TestData.PutInSprintAsync(db, task.Id, id);
        return task;
    }

    private async Task<DeleteSprintPayload> DeleteAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await DeleteAsync(db, sprintId, userId);
    }

    private Task<DeleteSprintPayload> DeleteAsync(ApplicationDbContext db, Guid sprintId, Guid userId) =>
        new DeleteSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new DeleteSprintInput(sprintId), userId, CancellationToken.None);

    private async Task<Exception?> TryDeleteAsync(Guid sprintId, Guid userId)
    {
        try
        {
            await DeleteAsync(sprintId, userId);
            return null;
        }
        catch (Exception error)
        {
            return error;
        }
    }

    private async Task StartAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new StartSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new StartSprintInput(sprintId), userId, CancellationToken.None);
    }

    private async Task CloseAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new CloseSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CloseSprintInput(sprintId), userId, CancellationToken.None);
    }

    private async Task AddAsync(Guid sprintId, Guid userId, params Guid[] taskIds)
    {
        await using var db = database.CreateDbContext();
        await new AddTasksToSprintHandler(db, new SprintTaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new AddTasksToSprintInput(sprintId, taskIds), userId, CancellationToken.None);
    }

    private async Task DeleteSubtaskAsync(Guid taskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), userId, CancellationToken.None);
    }

    private async Task<bool> SprintExistsAsync(Guid sprintId)
    {
        await using var db = database.CreateDbContext();
        return await db.sprints.IgnoreQueryFilters().AnyAsync(s => s.Id == sprintId);
    }

    private async Task<Dictionary<Guid, TaskItem>> SavedTasksAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().AsNoTracking()
            .Where(t => t.ProjectId == project.ProjectId)
            .ToDictionaryAsync(t => t.Id);
    }

    private async Task AssertUnchangedAsync(TestProject project, Guid sprintId, Guid taskId)
    {
        Assert.True(await SprintExistsAsync(sprintId));
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[taskId].SprintId);
    }
}
