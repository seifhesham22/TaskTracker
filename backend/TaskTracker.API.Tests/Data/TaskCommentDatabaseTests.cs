using Microsoft.EntityFrameworkCore;
using Npgsql;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Data;

[Collection(nameof(PostgresCollection))]
public class TaskCommentDatabaseTests(PostgresFixture database)
{
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\n\t \r\n")]
    public async Task Database_refuses_an_empty_comment_or_one_with_only_spaces(string body)
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() => InsertCommentAsync(db, taskId, project.MemberId, body));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_task_comments_Body_NotEmpty", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_comment_longer_than_10000_characters()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            InsertCommentAsync(db, taskId, project.MemberId, new string('x', TaskComment.BodyMaxLength + 1)));

        Assert.Equal(PostgresErrorCodes.StringDataRightTruncation, error.SqlState);
    }

    [Fact]
    public async Task Database_refuses_a_comment_on_a_task_that_does_not_exist()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            InsertCommentAsync(db, Guid.NewGuid(), project.MemberId, "Hello"));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_task_comments_tasks_TaskId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_a_comment_by_a_user_that_does_not_exist()
    {
        await using var db = database.CreateDbContext();
        var (_, taskId) = await GivenTaskAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            InsertCommentAsync(db, taskId, Guid.NewGuid(), "Hello"));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_task_comments_AspNetUsers_AuthorId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_keeps_the_author_of_a_comment_from_being_removed()
    {
        await using var db = database.CreateDbContext();
        var (_, taskId) = await GivenTaskAsync(db);
        var authorId = await TestData.CreateUserAsync(db);
        await InsertCommentAsync(db, taskId, authorId, "Hello");

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"AspNetUsers\" WHERE \"Id\" = {authorId}"));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_task_comments_AspNetUsers_AuthorId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_saves_a_comment_that_follows_the_rules()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);

        await InsertCommentAsync(db, taskId, project.MemberId, "Line one\nLine two");

        var saved = await db.taskComments.AsNoTracking().SingleAsync(c => c.TaskId == taskId);
        Assert.Equal("Line one\nLine two", saved.Body);
        Assert.Equal(project.MemberId, saved.AuthorId);
    }

    private static async Task<(TestProject Project, Guid TaskId)> GivenTaskAsync(ApplicationDbContext db)
    {
        var project = await TestData.CreateProjectAsync(db);
        var taskId = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt")
            VALUES ({taskId}, {project.ProjectId}, {project.BoardId}, {project.BacklogColumnId}, 'Task', 'V', 'V', false, now())
            """);
        return (project, taskId);
    }

    private static Task<int> InsertCommentAsync(ApplicationDbContext db, Guid taskId, Guid authorId, string body) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO task_comments ("Id", "TaskId", "AuthorId", "Body", "CreatedAt")
            VALUES ({Guid.NewGuid()}, {taskId}, {authorId}, {body}, now())
            """);
}
