using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Shared.Auth;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Notifications.GetNotifications
{
    [QueryType]
    public class GetNotificationsQuery
    {
        [Authorize]
        public Task<NotificationPage> GetNotificationsAsync(
            ClaimsPrincipal claimsPrincipal,
            [Service] GetNotificationsHandler handler,
            CancellationToken cancellationToken,
            int page = 1,
            int pageSize = Paging.DefaultPageSize)
            => handler.HandleAsync(claimsPrincipal.GetUserId(), page, pageSize, cancellationToken);
    }
}
