using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Entities
{
    public class NotificationEvent : Entity
    {
        public Guid ProjectId { get; private set; }
        public NotificationType Type { get; private set; }
        public Guid TaskId { get; private set; }
        public Guid? ActorId { get; private set; }
        public User? Actor { get; private set; }
        public ICollection<Notification> Notifications { get; private set; } = [];
        public ICollection<NotificationDateChange> DateChanges { get; private set; } = [];

        private NotificationEvent()
        {
        }

        public NotificationEvent(Guid projectId, NotificationType type, Guid taskId, Guid? actorId)
        {
            ProjectId = projectId;
            Type = type;
            TaskId = taskId;
            ActorId = actorId;
        }

        public bool Notify(Guid recipientId)
        {
            if (recipientId == ActorId || Notifications.Any(n => n.RecipientId == recipientId))
                return false;

            Notifications.Add(new Notification(Id, recipientId));
            return true;
        }

        public bool RecordDateChange(TaskDateField field, DateTime? oldDate, DateTime? newDate)
        {
            if (oldDate == newDate || DateChanges.Any(c => c.Field == field))
                return false;

            DateChanges.Add(new NotificationDateChange(Id, field, oldDate, newDate));
            return true;
        }
    }
}
