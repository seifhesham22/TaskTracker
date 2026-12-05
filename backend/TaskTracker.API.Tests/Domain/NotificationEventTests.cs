using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Tests.Domain;

public class NotificationEventTests
{
    [Fact]
    public void A_new_event_keeps_its_project_type_task_and_who_caused_it()
    {
        var projectId = Guid.NewGuid();
        var taskId = Guid.NewGuid();
        var actorId = Guid.NewGuid();
        var before = DateTime.UtcNow;

        var notificationEvent = new NotificationEvent(projectId, NotificationType.TaskAssigned, taskId, actorId);

        Assert.Equal(projectId, notificationEvent.ProjectId);
        Assert.Equal(NotificationType.TaskAssigned, notificationEvent.Type);
        Assert.Equal(taskId, notificationEvent.TaskId);
        Assert.Equal(actorId, notificationEvent.ActorId);
        Assert.InRange(notificationEvent.CreatedAt, before, DateTime.UtcNow);
        Assert.Empty(notificationEvent.Notifications);
    }

    [Fact]
    public void Each_recipient_gets_one_notification_for_the_event()
    {
        var notificationEvent = NewEvent(actorId: Guid.NewGuid());
        var first = Guid.NewGuid();
        var second = Guid.NewGuid();

        Assert.True(notificationEvent.Notify(first));
        Assert.True(notificationEvent.Notify(second));

        Assert.Equal(new[] { first, second }, notificationEvent.Notifications.Select(n => n.RecipientId));
        Assert.All(notificationEvent.Notifications, n => Assert.Equal(notificationEvent.Id, n.EventId));
    }

    [Fact]
    public void Notifying_the_same_recipient_again_adds_nothing()
    {
        var notificationEvent = NewEvent(actorId: Guid.NewGuid());
        var recipientId = Guid.NewGuid();
        notificationEvent.Notify(recipientId);

        Assert.False(notificationEvent.Notify(recipientId));

        Assert.Equal(recipientId, Assert.Single(notificationEvent.Notifications).RecipientId);
    }

    [Fact]
    public void The_person_who_caused_the_event_is_never_notified_about_it()
    {
        var actorId = Guid.NewGuid();
        var notificationEvent = NewEvent(actorId);

        Assert.False(notificationEvent.Notify(actorId));

        Assert.Empty(notificationEvent.Notifications);
    }

    [Fact]
    public void A_date_change_keeps_the_field_and_the_old_and_new_day()
    {
        var notificationEvent = NewEvent(actorId: Guid.NewGuid());
        var december5 = new DateTime(2026, 12, 5, 0, 0, 0, DateTimeKind.Utc);
        var december1 = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);

        Assert.True(notificationEvent.RecordDateChange(TaskDateField.StartDate, null, december1));
        Assert.True(notificationEvent.RecordDateChange(TaskDateField.DueDate, december5, null));

        Assert.Equal(
            new[] { (TaskDateField.StartDate, (DateTime?)null, (DateTime?)december1), (TaskDateField.DueDate, december5, null) },
            notificationEvent.DateChanges.Select(c => (c.Field, c.OldDate, c.NewDate)));
        Assert.All(notificationEvent.DateChanges, c => Assert.Equal(notificationEvent.Id, c.EventId));
    }

    [Fact]
    public void A_date_that_did_not_change_is_not_recorded()
    {
        var notificationEvent = NewEvent(actorId: Guid.NewGuid());
        var december5 = new DateTime(2026, 12, 5, 0, 0, 0, DateTimeKind.Utc);

        Assert.False(notificationEvent.RecordDateChange(TaskDateField.DueDate, december5, december5));
        Assert.False(notificationEvent.RecordDateChange(TaskDateField.StartDate, null, null));

        Assert.Empty(notificationEvent.DateChanges);
    }

    [Fact]
    public void Each_date_is_recorded_once_per_event()
    {
        var notificationEvent = NewEvent(actorId: Guid.NewGuid());
        var december5 = new DateTime(2026, 12, 5, 0, 0, 0, DateTimeKind.Utc);
        notificationEvent.RecordDateChange(TaskDateField.DueDate, null, december5);

        Assert.False(notificationEvent.RecordDateChange(TaskDateField.DueDate, december5, null));

        Assert.Equal(december5, Assert.Single(notificationEvent.DateChanges).NewDate);
    }

    private static NotificationEvent NewEvent(Guid actorId) =>
        new(Guid.NewGuid(), NotificationType.BlockingTaskDone, Guid.NewGuid(), actorId);
}
