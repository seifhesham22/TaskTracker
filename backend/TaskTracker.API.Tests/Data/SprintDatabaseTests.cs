using Microsoft.EntityFrameworkCore;
using Npgsql;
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
        var taskId = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt")
            VALUES ({taskId}, {project.ProjectId}, {project.BoardId}, {project.BacklogColumnId}, 'Task', 'V', 'V', false, now())
            """);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"SprintId\" = {Guid.NewGuid()} WHERE \"Id\" = {taskId}"));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_tasks_sprints_SprintId", error.ConstraintName);
    }

    private async Task<Guid> CreateValidSprintAsync()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        return await TestData.CreateSprintAsync(db, project.ProjectId);
    }
}
