using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Sprints.CloseSprint;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.MoveTask;
using TaskTracker.API.Shared.Completion;
using TaskTracker.API.Shared.Dependencies;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Sprints;

[Collection(nameof(PostgresCollection))]
public class CloseSprintHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Keeps_finished_tasks_in_the_sprint_and_takes_unfinished_ones_out_without_changing_them()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var otherSprintId = await GivenSprintAsync(project, "Sprint 2", started: false);
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, sprintId);
        var started = await CreateTaskAsync(project, "Started", project.InProgressColumnId, sprintId);
        var waiting = await CreateTaskAsync(project, "Waiting", project.BacklogColumnId, sprintId);
        var elsewhere = await CreateTaskAsync(project, "In another sprint", project.InProgressColumnId, otherSprintId);
        var outside = await CreateTaskAsync(project, "In no sprint", project.InProgressColumnId);
        var before = await SavedTasksAsync(project);

        await CloseAsync(sprintId, project.MemberId);

        var after = await SavedTasksAsync(project);
        Assert.Equal(sprintId, after[done.Id].SprintId);
        Assert.Null(after[started.Id].SprintId);
        Assert.Null(after[waiting.Id].SprintId);
        Assert.Equal(otherSprintId, after[elsewhere.Id].SprintId);
        Assert.Null(after[outside.Id].SprintId);
        Assert.Equal(before.Keys.Order(), after.Keys.Order());
        Assert.All(after.Values, t =>
        {
            Assert.Equal(before[t.Id].Title, t.Title);
            Assert.Equal(before[t.Id].ColumnId, t.ColumnId);
            Assert.Equal(before[t.Id].Rank, t.Rank);
        });
        Assert.Equal(
            new[] { (done.Id, true), (started.Id, false), (waiting.Id, false) }.Order(),
            (await SavedResultsAsync(sprintId)).Order());
        Assert.Empty(await SavedResultsAsync(otherSprintId));
        Assert.Equal(SprintStatus.Planned, (await SavedSprintAsync(otherSprintId)).Status);
    }

    [Fact]
    public async Task Saves_who_closed_the_sprint_and_when_and_returns_it_closed()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var before = DateTime.UtcNow;

        var closed = await CloseAsync(sprintId, project.MemberId);

        Assert.Equal(sprintId, closed.Id);
        Assert.Equal(SprintStatus.Closed, closed.Status);
        var saved = await SavedSprintAsync(sprintId);
        Assert.InRange(saved.ClosedAt!.Value, before.AddSeconds(-5), DateTime.UtcNow.AddSeconds(5));
        Assert.Equal(saved.ClosedAt.Value, closed.ClosedAt!.Value, TimeSpan.FromMilliseconds(1));
        Assert.Equal(project.MemberId, saved.ClosedById);
        Assert.Equal("Sprint 1", saved.Name);
    }

    [Fact]
    public async Task An_empty_sprint_can_be_closed()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);

        await CloseAsync(sprintId, project.MemberId);

        Assert.True((await SavedSprintAsync(sprintId)).IsClosed);
        Assert.Empty(await SavedResultsAsync(sprintId));
    }

    [Fact]
    public async Task A_deleted_subtask_in_the_sprint_is_left_out()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var parent = await CreateTaskAsync(project, "Parent", project.InProgressColumnId, sprintId);
        var deleted = await CreateTaskAsync(project, "Deleted", project.InProgressColumnId, sprintId, parent.Id);
        await DeleteSubtaskAsync(deleted.Id, project.MemberId);

        await CloseAsync(sprintId, project.MemberId);

        Assert.Equal(new[] { (parent.Id, false) }, await SavedResultsAsync(sprintId));
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().IgnoreQueryFilters().SingleAsync(t => t.Id == deleted.Id);
        Assert.Equal(sprintId, saved.SprintId);
    }

    [Fact]
    public async Task Closing_a_planned_sprint_is_refused_and_changes_nothing()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project, started: false);
        var started = await CreateTaskAsync(project, "Started", project.InProgressColumnId, sprintId);

        var error = await Assert.ThrowsAsync<DomainException>(() => CloseAsync(sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 1' hasn't started yet, so it can't be closed. Start it or delete it.", error.Message);
        Assert.Equal(SprintStatus.Planned, (await SavedSprintAsync(sprintId)).Status);
        await AssertStillOpenAsync(project, sprintId, started.Id);
    }

    [Fact]
    public async Task Closing_a_closed_sprint_is_refused_and_changes_nothing()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, sprintId);
        await CloseAsync(sprintId, project.MemberId);
        var closedAt = (await SavedSprintAsync(sprintId)).ClosedAt;
        var later = await CreateTaskAsync(project, "Added after", project.InProgressColumnId, sprintId);

        var error = await Assert.ThrowsAsync<DomainException>(() => CloseAsync(sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 1' is already closed.", error.Message);
        Assert.Equal(closedAt, (await SavedSprintAsync(sprintId)).ClosedAt);
        Assert.Equal(new[] { (done.Id, true) }, await SavedResultsAsync(sprintId));
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[later.Id].SprintId);
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_close_sprints(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var started = await CreateTaskAsync(project, "Started", project.InProgressColumnId, sprintId);
        Guid memberId;
        await using (var db = database.CreateDbContext())
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => CloseAsync(sprintId, memberId));

        Assert.Equal("Only the owner of the project can close sprints.", error.Message);
        await AssertStillOpenAsync(project, sprintId, started.Id);
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var started = await CreateTaskAsync(project, "Started", project.InProgressColumnId, sprintId);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CloseAsync(sprintId, outsiderId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
        await AssertStillOpenAsync(project, sprintId, started.Id);
    }

    [Fact]
    public async Task An_unknown_sprint_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CloseAsync(unknownId, project.MemberId));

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

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CloseAsync(sprintId, project.MemberId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_failure_while_saving_saves_nothing_at_all()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, sprintId);
        var started = await CreateTaskAsync(project, "Started", project.InProgressColumnId, sprintId);
        var trigger = $"fail_results_{sprintId:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_sprint_task_result() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while closing the sprint.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE INSERT ON sprint_task_results
            FOR EACH ROW WHEN (NEW."SprintId" = '{sprintId}')
            EXECUTE FUNCTION fail_sprint_task_result();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON sprint_task_results;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => CloseAsync(sprintId, project.MemberId));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        await AssertStillOpenAsync(project, sprintId, started.Id);
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[done.Id].SprintId);
    }

    [Fact]
    public async Task A_task_finished_while_the_sprint_is_being_closed_counts_as_finished()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var finishing = await CreateTaskAsync(project, "Finishing", project.InProgressColumnId, sprintId);
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("\"SprintId\" = @"),
            () => MoveAsync(finishing.Id, project.DoneColumnId)));

        await CloseAsync(db, sprintId, project.MemberId);

        Assert.Equal(new[] { (finishing.Id, true) }, await SavedResultsAsync(sprintId));
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[finishing.Id].SprintId);
    }

    [Fact]
    public async Task Two_closes_at_the_same_time_close_the_sprint_once()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, sprintId);
        var started = await CreateTaskAsync(project, "Started", project.InProgressColumnId, sprintId);

        var results = await Task.WhenAll(
            TryCloseAsync(sprintId, project.MemberId),
            TryCloseAsync(sprintId, project.MemberId));

        Assert.Single(results, r => r is null);
        Assert.Single(results, r => r is DomainException);
        Assert.Equal(
            new[] { (done.Id, true), (started.Id, false) }.Order(),
            (await SavedResultsAsync(sprintId)).Order());
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task<Guid> GivenSprintAsync(TestProject project, string name = "Sprint 1", bool started = true)
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateSprintAsync(db, project.ProjectId, name, started: started);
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

    private async Task<SprintNode> CloseAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await CloseAsync(db, sprintId, userId);
    }

    private Task<SprintNode> CloseAsync(ApplicationDbContext db, Guid sprintId, Guid userId) =>
        new CloseSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CloseSprintInput(sprintId), userId, CancellationToken.None);

    private async Task<Exception?> TryCloseAsync(Guid sprintId, Guid userId)
    {
        try
        {
            await CloseAsync(sprintId, userId);
            return null;
        }
        catch (Exception error)
        {
            return error;
        }
    }

    private async Task MoveAsync(Guid taskId, Guid columnId)
    {
        await using var db = database.CreateDbContext();
        var ownerId = await TestData.OwnerOfTaskAsync(db, taskId);
        await new MoveTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskPositionService(db), new TaskCompletionGuard(db), new TaskBlockerGuard(db), new TaskNotifier(db))
            .HandleAsync(new MoveTaskInput(taskId, columnId), ownerId, CancellationToken.None);
    }

    private async Task DeleteSubtaskAsync(Guid taskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), userId, CancellationToken.None);
    }

    private async Task<Sprint> SavedSprintAsync(Guid sprintId)
    {
        await using var db = database.CreateDbContext();
        return await db.sprints.IgnoreQueryFilters().AsNoTracking().SingleAsync(s => s.Id == sprintId);
    }

    private async Task<Dictionary<Guid, TaskItem>> SavedTasksAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().AsNoTracking()
            .Where(t => t.ProjectId == project.ProjectId)
            .ToDictionaryAsync(t => t.Id);
    }

    private async Task<(Guid TaskId, bool Finished)[]> SavedResultsAsync(Guid sprintId)
    {
        await using var db = database.CreateDbContext();
        var rows = await db.sprintTaskResults.AsNoTracking()
            .Where(r => r.SprintId == sprintId)
            .Select(r => new { r.TaskId, r.Finished })
            .ToListAsync();
        return rows.Select(r => (r.TaskId, r.Finished)).ToArray();
    }

    private async Task AssertStillOpenAsync(TestProject project, Guid sprintId, Guid taskId)
    {
        var sprint = await SavedSprintAsync(sprintId);
        Assert.False(sprint.IsClosed);
        Assert.Null(sprint.ClosedById);
        Assert.Empty(await SavedResultsAsync(sprintId));
        Assert.Equal(sprintId, (await SavedTasksAsync(project))[taskId].SprintId);
    }
}
