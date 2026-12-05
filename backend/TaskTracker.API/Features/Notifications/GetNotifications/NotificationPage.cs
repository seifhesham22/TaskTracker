using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Notifications.GetNotifications
{
    public sealed record NotificationPage(IReadOnlyList<NotificationNode> Items, int TotalCount, int Page, int PageSize)
    {
        public int TotalPages => Paging.TotalPages(TotalCount, PageSize);
        public bool HasNextPage => Page < TotalPages;
        public bool HasPreviousPage => Page > 1;
    }
}
