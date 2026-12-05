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

    private static NotificationEvent NewEvent(Guid actorId) =>
        new(Guid.NewGuid(), NotificationType.BlockingTaskDone, Guid.NewGuid(), actorId);
}
