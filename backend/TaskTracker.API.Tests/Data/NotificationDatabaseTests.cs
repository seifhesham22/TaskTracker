using Microsoft.EntityFrameworkCore;
using Npgsql;
using TaskTracker.API.Data;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Data;

[Collection(nameof(PostgresCollection))]
public class NotificationDatabaseTests(PostgresFixture database)
{
    [Fact]
    public async Task Database_refuses_a_second_notification_for_the_same_recipient_and_event()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var eventId = await InsertEventAsync(db, project.ProjectId, taskId, project.MemberId);
        var recipientId = await TestData.CreateUserAsync(db);
        await InsertNotificationAsync(db, eventId, recipientId);

        var error = await Assert.ThrowsAsync<PostgresException>(() => InsertNotificationAsync(db, eventId, recipientId));

        Assert.Equal(PostgresErrorCodes.UniqueViolation, error.SqlState);
        Assert.Equal("IX_notifications_EventId_RecipientId", error.ConstraintName);
    }

    [Fact]
    public async Task Database_refuses_an_event_about_a_task_that_does_not_exist()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            InsertEventAsync(db, project.ProjectId, Guid.NewGuid(), project.MemberId));

        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, error.SqlState);
        Assert.Equal("FK_notification_events_tasks_TaskId", error.ConstraintName);
    }

    [Fact]
    public async Task Removing_the_user_who_caused_an_event_keeps_the_event_without_them()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var actorId = await TestData.CreateUserAsync(db);
        var eventId = await InsertEventAsync(db, project.ProjectId, taskId, actorId);
        await InsertNotificationAsync(db, eventId, project.MemberId);

        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"AspNetUsers\" WHERE \"Id\" = {actorId}");

        var saved = await db.notificationEvents.AsNoTracking().Include(e => e.Notifications).SingleAsync(e => e.Id == eventId);
        Assert.Null(saved.ActorId);
        Assert.Equal(project.MemberId, Assert.Single(saved.Notifications).RecipientId);
    }

    [Fact]
    public async Task Removing_a_recipient_removes_only_their_notifications()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var eventId = await InsertEventAsync(db, project.ProjectId, taskId, project.MemberId);
        var leaving = await TestData.CreateUserAsync(db);
        var staying = await TestData.CreateUserAsync(db);
        await InsertNotificationAsync(db, eventId, leaving);
        await InsertNotificationAsync(db, eventId, staying);

        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"AspNetUsers\" WHERE \"Id\" = {leaving}");

        Assert.Equal(staying, await db.notifications.Where(n => n.EventId == eventId).Select(n => n.RecipientId).SingleAsync());
    }

    [Fact]
    public async Task Database_refuses_a_second_change_of_the_same_date_in_one_event()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var eventId = await InsertEventAsync(db, project.ProjectId, taskId, project.MemberId);
        await InsertDateChangeAsync(db, eventId, "DueDate");

        var error = await Assert.ThrowsAsync<PostgresException>(() => InsertDateChangeAsync(db, eventId, "DueDate"));

        Assert.Equal(PostgresErrorCodes.UniqueViolation, error.SqlState);
        Assert.Equal("IX_notification_date_changes_EventId_Field", error.ConstraintName);
    }

    [Fact]
    public async Task Removing_an_event_removes_its_date_changes()
    {
        await using var db = database.CreateDbContext();
        var (project, taskId) = await GivenTaskAsync(db);
        var eventId = await InsertEventAsync(db, project.ProjectId, taskId, project.MemberId);
        await InsertDateChangeAsync(db, eventId, "StartDate");
        await InsertDateChangeAsync(db, eventId, "DueDate");

        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM notification_events WHERE \"Id\" = {eventId}");

        Assert.False(await db.notificationDateChanges.AnyAsync(c => c.EventId == eventId));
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

    private static async Task<Guid> InsertEventAsync(ApplicationDbContext db, Guid projectId, Guid taskId, Guid actorId)
    {
        var eventId = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO notification_events ("Id", "ProjectId", "Type", "TaskId", "ActorId", "CreatedAt")
            VALUES ({eventId}, {projectId}, 'TaskAssigned', {taskId}, {actorId}, now())
            """);
        return eventId;
    }

    private static Task<int> InsertDateChangeAsync(ApplicationDbContext db, Guid eventId, string field) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO notification_date_changes ("Id", "EventId", "Field", "OldDate", "NewDate", "CreatedAt")
            VALUES ({Guid.NewGuid()}, {eventId}, {field}, NULL, '2026-12-05T00:00:00Z', now())
            """);

    private static Task<int> InsertNotificationAsync(ApplicationDbContext db, Guid eventId, Guid recipientId) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO notifications ("Id", "EventId", "RecipientId", "CreatedAt")
            VALUES ({Guid.NewGuid()}, {eventId}, {recipientId}, now())
            """);
}
