using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Sprints.CloseSprint;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Features.Sprints.StartSprint;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Sprints;

[Collection(nameof(PostgresCollection))]
public class StartSprintHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Makes_a_planned_sprint_active_from_today_for_its_days_and_keeps_its_tasks()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        var taskId = await GivenTaskInSprintAsync(project, sprintId);
        var dayBefore = DateTime.UtcNow.Date;

        var started = await StartAsync(sprintId, project.MemberId);

        Assert.Equal(sprintId, started.Id);
        Assert.Equal(SprintStatus.Active, started.Status);
        Assert.Equal(14, started.DurationDays);
        Assert.InRange(started.StartDate!.Value, dayBefore, DateTime.UtcNow.Date);
        Assert.Equal(started.StartDate.Value.AddDays(13), started.EndDate);
        Assert.Null(started.ClosedAt);
        var saved = await SavedSprintAsync(sprintId);
        Assert.Equal(started.StartDate, saved.StartDate);
        Assert.Equal(started.EndDate, saved.EndDate);
        Assert.Equal(SprintStatus.Active, saved.Status);
        Assert.Equal(sprintId, await SprintOfTaskAsync(taskId));
    }

    [Fact]
    public async Task A_started_sprint_cannot_start_again()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        await StartAsync(sprintId, project.MemberId);
        var before = await SavedSprintAsync(sprintId);

        var error = await Assert.ThrowsAsync<DomainException>(() => StartAsync(sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 1' has already started.", error.Message);
        var after = await SavedSprintAsync(sprintId);
        Assert.Equal(before.StartDate, after.StartDate);
        Assert.Equal(before.EndDate, after.EndDate);
    }

    [Fact]
    public async Task A_closed_sprint_cannot_start_again()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        await StartAsync(sprintId, project.MemberId);
        await CloseAsync(sprintId, project.MemberId);

        var error = await Assert.ThrowsAsync<DomainException>(() => StartAsync(sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 1' is closed, so it can't start again.", error.Message);
        Assert.Equal(SprintStatus.Closed, (await SavedSprintAsync(sprintId)).Status);
    }

    [Fact]
    public async Task Another_active_sprint_on_the_board_stops_it_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var activeId = await GivenSprintAsync(project, "Sprint 1");
        var sprintId = await GivenSprintAsync(project, "Sprint 2");
        await StartAsync(activeId, project.MemberId);

        var error = await Assert.ThrowsAsync<DomainException>(() => StartAsync(sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 1' is already active on this board. Close it before you start another one.", error.Message);
        var saved = await SavedSprintAsync(sprintId);
        Assert.Equal(SprintStatus.Planned, saved.Status);
        Assert.Null(saved.StartDate);
        Assert.Null(saved.EndDate);
    }

    [Fact]
    public async Task An_active_sprint_on_another_board_does_not_stop_it()
    {
        var project = await GivenProjectAsync();
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        Guid otherSprintId;
        await using (var db = database.CreateDbContext())
            otherSprintId = await TestData.CreateSprintAsync(db, project.ProjectId, "Other board", otherBoardId, started: true);
        var sprintId = await GivenSprintAsync(project);

        var started = await StartAsync(sprintId, project.MemberId);

        Assert.Equal(SprintStatus.Active, started.Status);
        Assert.Equal(SprintStatus.Active, (await SavedSprintAsync(otherSprintId)).Status);
    }

    [Fact]
    public async Task The_next_sprint_can_start_once_the_active_one_is_closed()
    {
        var project = await GivenProjectAsync();
        var firstId = await GivenSprintAsync(project, "Sprint 1");
        var nextId = await GivenSprintAsync(project, "Sprint 2");
        await StartAsync(firstId, project.MemberId);
        await CloseAsync(firstId, project.MemberId);

        var started = await StartAsync(nextId, project.MemberId);

        Assert.Equal(SprintStatus.Active, started.Status);
        Assert.Equal(SprintStatus.Closed, (await SavedSprintAsync(firstId)).Status);
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_start_sprints(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        Guid memberId;
        await using (var db = database.CreateDbContext())
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => StartAsync(sprintId, memberId));

        Assert.Equal("Only the owner of the project can start sprints.", error.Message);
        Assert.Equal(SprintStatus.Planned, (await SavedSprintAsync(sprintId)).Status);
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => StartAsync(sprintId, outsiderId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
        Assert.Equal(SprintStatus.Planned, (await SavedSprintAsync(sprintId)).Status);
    }

    [Fact]
    public async Task An_unknown_sprint_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => StartAsync(unknownId, project.MemberId));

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

        var error = await Assert.ThrowsAsync<NotFoundException>(() => StartAsync(sprintId, project.MemberId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_sprint_on_a_deleted_board_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project);
        await using (var db = database.CreateDbContext())
            await db.boards.Where(b => b.Id == project.BoardId)
                .ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => StartAsync(sprintId, project.MemberId));

        Assert.Equal($"Sprint '{sprintId}' was not found.", error.Message);
    }

    [Fact]
    public async Task Two_sprints_of_a_board_started_at_the_same_time_leave_only_one_active()
    {
        var project = await GivenProjectAsync();
        var sprintId = await GivenSprintAsync(project, "Sprint 1");
        var otherId = await GivenSprintAsync(project, "Sprint 2");
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("\"ClosedAt\" IS NULL"),
            () => StartAsync(otherId, project.MemberId)));

        var error = await Assert.ThrowsAsync<DomainException>(() => StartAsync(db, sprintId, project.MemberId));

        Assert.Equal("Sprint 'Sprint 2' is already active on this board. Close it before you start another one.", error.Message);
        Assert.Equal(SprintStatus.Planned, (await SavedSprintAsync(sprintId)).Status);
        Assert.Equal(SprintStatus.Active, (await SavedSprintAsync(otherId)).Status);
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

    private async Task<Guid> GivenTaskInSprintAsync(TestProject project, Guid sprintId)
    {
        var taskId = Guid.NewGuid();
        await using var db = database.CreateDbContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt", "SprintId")
            VALUES ({taskId}, {project.ProjectId}, {project.BoardId}, {project.BacklogColumnId}, 'Task', 'V', 'V', false, now(), {sprintId})
            """);
        return taskId;
    }

    private async Task<SprintNode> StartAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await StartAsync(db, sprintId, userId);
    }

    private Task<SprintNode> StartAsync(ApplicationDbContext db, Guid sprintId, Guid userId) =>
        new StartSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new StartSprintInput(sprintId), userId, CancellationToken.None);

    private async Task CloseAsync(Guid sprintId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new CloseSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CloseSprintInput(sprintId), userId, CancellationToken.None);
    }

    private async Task<Sprint> SavedSprintAsync(Guid sprintId)
    {
        await using var db = database.CreateDbContext();
        return await db.sprints.IgnoreQueryFilters().AsNoTracking().SingleAsync(s => s.Id == sprintId);
    }

    private async Task<Guid?> SprintOfTaskAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().Where(t => t.Id == taskId).Select(t => t.SprintId).SingleAsync();
    }
}
