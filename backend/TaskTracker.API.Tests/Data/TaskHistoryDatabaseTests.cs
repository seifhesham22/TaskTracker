using Microsoft.EntityFrameworkCore;
using Npgsql;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Data;

[Collection(nameof(PostgresCollection))]
public class TaskHistoryDatabaseTests(PostgresFixture database)
{
    private const string Refused = "Task history can't be changed or deleted.";

    [Fact]
    public async Task Database_saves_an_entry_with_its_changes()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);

        var entryId = await InsertEntryAsync(db, taskId, project.MemberId);

        var saved = await db.taskHistory.AsNoTracking().Include(e => e.Changes).SingleAsync(e => e.Id == entryId);
        Assert.Equal(taskId, saved.TaskId);
        Assert.Equal(project.MemberId, saved.ActorId);
        var change = Assert.Single(saved.Changes);
        Assert.Equal((TaskHistoryField.Title, "Old title", "New title"), (change.Field, change.OldValue, change.NewValue));
    }

    [Fact]
    public async Task Database_refuses_to_change_an_entry_or_a_change()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId);
        var otherId = await TestData.CreateUserAsync(db);

        var entryError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE task_history SET \"ActorId\" = {otherId} WHERE \"Id\" = {entryId}"));
        var changeError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE task_field_changes SET \"NewValue\" = 'Rewritten' WHERE \"EntryId\" = {entryId}"));

        Assert.Equal(Refused, entryError.MessageText);
        Assert.Equal(Refused, changeError.MessageText);
        var saved = await db.taskHistory.AsNoTracking().Include(e => e.Changes).SingleAsync(e => e.Id == entryId);
        Assert.Equal(project.MemberId, saved.ActorId);
        Assert.Equal("New title", Assert.Single(saved.Changes).NewValue);
    }

    [Fact]
    public async Task Database_refuses_to_delete_an_entry_or_a_change()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId);

        var changeError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM task_field_changes WHERE \"EntryId\" = {entryId}"));
        var entryError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM task_history WHERE \"Id\" = {entryId}"));

        Assert.Equal(Refused, changeError.MessageText);
        Assert.Equal(Refused, entryError.MessageText);
        Assert.Equal(1, await db.taskFieldChanges.CountAsync(c => c.EntryId == entryId));
    }

    [Fact]
    public async Task Database_refuses_a_change_made_through_ef_core_too()
    {
        var entryId = Guid.Empty;
        await using (var db = database.CreateDbContext())
        {
            var (project, taskId) = await GivenTaskAsync(db);
            entryId = await InsertEntryAsync(db, taskId, project.MemberId);
        }

        await using (var db = database.CreateDbContext())
        {
            var entry = await db.taskHistory.SingleAsync(e => e.Id == entryId);
            db.taskHistory.Remove(entry);

            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());

            Assert.Equal(Refused, Assert.IsType<PostgresException>(error.InnerException).MessageText);
        }

        await using (var db = database.CreateDbContext())
            Assert.True(await db.taskHistory.AnyAsync(e => e.Id == entryId));
    }

    [Fact]
    public async Task Database_keeps_one_change_per_field_in_an_entry()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId);

        var error = await Assert.ThrowsAsync<PostgresException>(() => InsertChangeAsync(db, entryId, "Title", "New title", "Newer title"));

        Assert.Equal(PostgresErrorCodes.UniqueViolation, error.SqlState);
        Assert.Equal("IX_task_field_changes_EntryId_Field", error.ConstraintName);
    }

    [Fact]
    public async Task Removing_the_account_of_the_actor_or_the_assignee_keeps_the_history_without_them()
    {
        await using var db = database.CreateDbContext();
        var (_, taskId) = await GivenTaskAsync(db);
        var actorId = await TestData.CreateUserAsync(db);
        var assigneeId = await TestData.CreateUserAsync(db);
        var entryId = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO task_history ("Id", "TaskId", "ActorId", "CreatedAt") VALUES ({entryId}, {taskId}, {actorId}, now());
            INSERT INTO task_field_changes ("Id", "EntryId", "Field", "AssigneeId", "CreatedAt")
            VALUES ({Guid.NewGuid()}, {entryId}, 'AssigneeAdded', {assigneeId}, now());
            """);

        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"AspNetUsers\" WHERE \"Id\" IN ({actorId}, {assigneeId})");

        var saved = await db.taskHistory.AsNoTracking().Include(e => e.Changes).SingleAsync(e => e.Id == entryId);
        Assert.Null(saved.ActorId);
        var change = Assert.Single(saved.Changes);
        Assert.Equal(TaskHistoryField.AssigneeAdded, change.Field);
        Assert.Null(change.AssigneeId);
    }

    [Fact]
    public async Task Removing_a_task_from_the_database_removes_its_history_with_it()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId);

        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM tasks WHERE \"Id\" = {taskId}");

        Assert.False(await db.taskHistory.IgnoreQueryFilters().AnyAsync(e => e.Id == entryId));
        Assert.False(await db.taskFieldChanges.IgnoreQueryFilters().AnyAsync(c => c.EntryId == entryId));
    }

    [Fact]
    public async Task The_history_of_a_deleted_task_is_kept_but_hidden()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId);

        await db.Set<TaskItem>().Where(t => t.Id == taskId).ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));

        Assert.False(await db.taskHistory.AnyAsync(e => e.Id == entryId));
        Assert.False(await db.taskFieldChanges.AnyAsync(c => c.EntryId == entryId));
        Assert.True(await db.taskHistory.IgnoreQueryFilters().AnyAsync(e => e.Id == entryId));
    }

    [Fact]
    public async Task Database_lets_a_whole_entry_be_deleted_once_it_is_older_than_the_retention_period()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId, TimeSpan.FromDays(TaskHistoryEntry.RetentionDays).Add(TimeSpan.FromHours(1)));

        var deleted = await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM task_history WHERE \"Id\" = {entryId}");

        Assert.Equal(1, deleted);
        Assert.False(await db.taskFieldChanges.IgnoreQueryFilters().AnyAsync(c => c.EntryId == entryId));
    }

    [Fact]
    public async Task Database_refuses_to_delete_an_entry_before_the_end_of_the_retention_period()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId, TimeSpan.FromDays(TaskHistoryEntry.RetentionDays).Subtract(TimeSpan.FromHours(1)));

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM task_history WHERE \"Id\" = {entryId}"));

        Assert.Equal(Refused, error.MessageText);
        Assert.True(await db.taskHistory.AnyAsync(e => e.Id == entryId));
    }

    [Fact]
    public async Task Database_refuses_to_change_an_old_entry_or_delete_one_of_its_changes_alone()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var entryId = await InsertEntryAsync(db, taskId, project.MemberId, TimeSpan.FromDays(TaskHistoryEntry.RetentionDays + 30));

        var entryError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE task_history SET \"ActorId\" = NULL WHERE \"Id\" = {entryId}"));
        var changeError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"UPDATE task_field_changes SET \"NewValue\" = 'Rewritten' WHERE \"EntryId\" = {entryId}"));
        var deleteError = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM task_field_changes WHERE \"EntryId\" = {entryId}"));

        Assert.All(new[] { entryError, changeError, deleteError }, e => Assert.Equal(Refused, e.MessageText));
        var saved = await db.taskHistory.AsNoTracking().Include(e => e.Changes).SingleAsync(e => e.Id == entryId);
        Assert.Equal(project.MemberId, saved.ActorId);
        Assert.Equal("New title", Assert.Single(saved.Changes).NewValue);
    }

    [Fact]
    public async Task Database_refuses_an_entry_for_a_task_that_does_not_exist()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() => InsertEntryAsync(db, Guid.NewGuid(), project.MemberId));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_task_history_tasks_TaskId", error.ConstraintName);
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

    private static async Task<Guid> InsertEntryAsync(ApplicationDbContext db, Guid taskId, Guid actorId, TimeSpan age = default)
    {
        var entryId = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO task_history ("Id", "TaskId", "ActorId", "CreatedAt") VALUES ({entryId}, {taskId}, {actorId}, now() - {age})
            """);
        await InsertChangeAsync(db, entryId, "Title", "Old title", "New title");
        return entryId;
    }

    private static Task<int> InsertChangeAsync(ApplicationDbContext db, Guid entryId, string field, string oldValue, string newValue) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO task_field_changes ("Id", "EntryId", "Field", "OldValue", "NewValue", "CreatedAt")
            VALUES ({Guid.NewGuid()}, {entryId}, {field}, {oldValue}, {newValue}, now())
            """);
}
