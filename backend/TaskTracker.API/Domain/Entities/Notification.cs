namespace TaskTracker.API.Domain.Entities
{
    public class Notification : Entity
    {
        public Guid EventId { get; private set; }
        public NotificationEvent Event { get; private set; } = null!;
        public Guid RecipientId { get; private set; }
        public User Recipient { get; private set; } = null!;

        private Notification()
        {
        }

        public Notification(Guid eventId, Guid recipientId)
        {
            EventId = eventId;
            RecipientId = recipientId;
        }
    }
}
