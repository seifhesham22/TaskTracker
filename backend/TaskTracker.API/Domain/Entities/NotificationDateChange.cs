using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Entities
{
    public class NotificationDateChange : Entity
    {
        public Guid EventId { get; private set; }
        public NotificationEvent Event { get; private set; } = null!;
        public TaskDateField Field { get; private set; }
        public DateTime? OldDate { get; private set; }
        public DateTime? NewDate { get; private set; }

        private NotificationDateChange()
        {
        }

        public NotificationDateChange(Guid eventId, TaskDateField field, DateTime? oldDate, DateTime? newDate)
        {
            EventId = eventId;
            Field = field;
            OldDate = oldDate;
            NewDate = newDate;
        }
    }
}
