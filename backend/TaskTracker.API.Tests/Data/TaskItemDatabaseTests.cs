using Microsoft.EntityFrameworkCore;
using Npgsql;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Data;

[Collection(nameof(PostgresCollection))]
public class TaskItemDatabaseTests(PostgresFixture database)
{
    [Fact]
    public async Task Database_refuses_a_task_without_a_title()
    {
        var taskId = await CreateValidTaskAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"Title\" = NULL WHERE \"Id\" = {taskId}"));

        Assert.Equal(PostgresErrorCodes.NotNullViolation, error.SqlState);
        Assert.Equal("Title", error.ColumnName);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Database_refuses_an_empty_title(string title)
    {
        var taskId = await CreateValidTaskAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"Title\" = {title} WHERE \"Id\" = {taskId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_tasks_Title_NotEmpty", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_task_without_a_board()
    {
        var taskId = await CreateValidTaskAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"BoardId\" = NULL WHERE \"Id\" = {taskId}"));

        Assert.Equal(PostgresErrorCodes.NotNullViolation, error.SqlState);
        Assert.Equal("BoardId", error.ColumnName);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(101)]
    public async Task Database_refuses_story_points_outside_0_to_100(int storyPoints)
    {
        var taskId = await CreateValidTaskAsync();
        await using var db = database.CreateDbContext();

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"StoryPoints\" = {storyPoints} WHERE \"Id\" = {taskId}"));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_tasks_StoryPoints_Range", error.ConstraintName);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(100)]
    public async Task Database_keeps_story_points_from_0_to_100(int storyPoints)
    {
        var taskId = await CreateValidTaskAsync();
        await using var db = database.CreateDbContext();

        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE tasks SET \"StoryPoints\" = {storyPoints} WHERE \"Id\" = {taskId}");

        Assert.Equal(storyPoints, await db.Set<TaskItem>().Where(t => t.Id == taskId).Select(t => t.StoryPoints).SingleAsync());
    }

    private async Task<Guid> CreateValidTaskAsync()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        var task = await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(new CreateTaskInput(project.BoardId, null, "Valid task", null, null, null, null), project.MemberId, CancellationToken.None);
        return task.Id;
    }
}
