using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Users.Nodes;

namespace TaskTracker.API.Features.Notifications.GetNotifications
{
    [GraphQLName("Notification")]
    public sealed record NotificationNode(
        Guid Id,
        NotificationType Type,
        DateTime CreatedAt,
        UserNode? Actor,
        NotificationTaskNode? Task,
        IReadOnlyList<NotificationDateChangeNode> DateChanges);
}
