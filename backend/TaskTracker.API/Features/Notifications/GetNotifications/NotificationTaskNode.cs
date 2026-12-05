namespace TaskTracker.API.Features.Notifications.GetNotifications
{
    [GraphQLName("NotificationTask")]
    public sealed record NotificationTaskNode(
        Guid Id,
        string ReadableId,
        string Title,
        Guid ProjectId,
        string ProjectName,
        Guid BoardId);
}
