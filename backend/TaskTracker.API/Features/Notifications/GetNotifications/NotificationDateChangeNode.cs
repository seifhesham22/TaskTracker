using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Features.Notifications.GetNotifications
{
    [GraphQLName("NotificationDateChange")]
    public sealed record NotificationDateChangeNode(TaskDateField Field, DateTime? OldDate, DateTime? NewDate);
}
