using Microsoft.EntityFrameworkCore;
using Npgsql;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Data;

[Collection(nameof(PostgresCollection))]
public class SprintDatabaseTests(PostgresFixture database)
{
    [Fact]
    public async Task Database_refuses_an_end_date_before_the_start_date()
    {
        var sprintId = await CreateValidSprintAsync(started: true);
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE sprints SET \"EndDate\" = \"StartDate\" - interval '1 day' WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_sprints_EndDate_NotBeforeStartDate", error.ConstraintName);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(31)]
    public async Task Database_refuses_a_length_outside_1_to_30_days(int days)
    {
        var sprintId = await CreateValidSprintAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE sprints SET \"DurationDays\" = {days} WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_sprints_DurationDays_Range", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_start_date_without_an_end_date()
    {
        var sprintId = await CreateValidSprintAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE sprints SET \"StartDate\" = '2026-12-07' WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_sprints_Dates_SetTogether", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_closing_a_sprint_that_never_started()
    {
        var sprintId = await CreateValidSprintAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE sprints SET \"ClosedAt\" = now() WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_sprints_Closed_OnlyAfterStart", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_second_active_sprint_on_a_board()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 1", started: true);
        var sprintId = await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 2");

        var error = await Assert.ThrowsAsync<PostgresException>(() => StartWithSqlAsync(db, sprintId));

        Assert.Equal(PostgresErrorCodes.UniqueViolation, error.SqlState);
        Assert.Equal("IX_sprints_BoardId_Active", error.ConstraintName);
    }

    [Fact]
    public async Task Database_keeps_one_active_sprint_per_board_next_to_planned_and_closed_ones()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        var (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var closedId = await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 0", started: true);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE sprints SET \"ClosedAt\" = now() WHERE \"Id\" = {closedId}");
        var activeId = await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 1");
        await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 2");
        await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 3");
        var otherBoardActiveId = await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 1", otherBoardId);

        await StartWithSqlAsync(db, activeId);
        await StartWithSqlAsync(db, otherBoardActiveId);

        var active = await db.sprints.AsNoTracking()
            .Where(s => s.ProjectId == project.ProjectId && s.StartDate != null && s.ClosedAt == null)
            .Select(s => s.Id)
            .ToListAsync();
        Assert.Equal(new[] { activeId, otherBoardActiveId }.Order(), active.Order());
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Database_refuses_an_empty_name(string name)
    {
        var sprintId = await CreateValidSprintAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE sprints SET \"Name\" = {name} WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_sprints_Name_NotEmpty", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_task_in_a_sprint_that_does_not_exist()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        var taskId = await InsertTaskAsync(db, project);

        var error = await Assert.ThrowsAsync<PostgresException>(() => PutInSprintAsync(db, taskId, Guid.NewGuid()));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_tasks_sprints_BoardId_SprintId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_task_in_a_sprint_of_another_board()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        var (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var otherSprintId = await TestData.CreateSprintAsync(db, project.ProjectId, boardId: otherBoardId);
        var taskId = await InsertTaskAsync(db, project);

        var error = await Assert.ThrowsAsync<PostgresException>(() => PutInSprintAsync(db, taskId, otherSprintId));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_tasks_sprints_BoardId_SprintId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_sprint_on_a_board_of_another_project()
    {
        var sprintId = await CreateValidSprintAsync();
        await using var db = database.CreateDbContext();
        var otherProject = await TestData.CreateProjectAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE sprints SET \"BoardId\" = {otherProject.BoardId} WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_sprints_boards_ProjectId_BoardId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_keeps_a_task_in_a_sprint_of_its_own_project()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        var sprintId = await TestData.CreateSprintAsync(db, project.ProjectId);
        var taskId = await InsertTaskAsync(db, project);

        await PutInSprintAsync(db, taskId, sprintId);

        Assert.Equal(sprintId, await db.Set<TaskItem>().Where(t => t.Id == taskId).Select(t => t.SprintId).SingleAsync());
    }

    private async Task<Guid> CreateValidSprintAsync(bool started = false)
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        return await TestData.CreateSprintAsync(db, project.ProjectId, started: started);
    }

    private static Task<int> StartWithSqlAsync(ApplicationDbContext db, Guid sprintId) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE sprints SET \"StartDate\" = '2026-12-07', \"EndDate\" = '2026-12-20' WHERE \"Id\" = {sprintId}");

    private static async Task<Guid> InsertTaskAsync(ApplicationDbContext db, TestProject project)
    {
        var taskId = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt")
            VALUES ({taskId}, {project.ProjectId}, {project.BoardId}, {project.BacklogColumnId}, 'Task', 'V', 'V', false, now())
            """);
        return taskId;
    }

    private static Task<int> PutInSprintAsync(ApplicationDbContext db, Guid taskId, Guid sprintId) =>
        db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"SprintId\" = {sprintId} WHERE \"Id\" = {taskId}");
}
