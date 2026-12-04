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
        var sprintId = await CreateValidSprintAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE sprints SET \"EndDate\" = \"StartDate\" - interval '1 day' WHERE \"Id\" = {sprintId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_sprints_EndDate_NotBeforeStartDate", error.ConstraintName);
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

    private async Task<Guid> CreateValidSprintAsync()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        return await TestData.CreateSprintAsync(db, project.ProjectId);
    }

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
