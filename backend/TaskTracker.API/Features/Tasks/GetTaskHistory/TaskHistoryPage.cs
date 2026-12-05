using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetTaskHistory
{
    public sealed record TaskHistoryPage(IReadOnlyList<TaskHistoryEntryNode> Items, int TotalCount, int Page, int PageSize)
    {
        public int TotalPages => Paging.TotalPages(TotalCount, PageSize);
        public bool HasNextPage => Page < TotalPages;
        public bool HasPreviousPage => Page > 1;
    }
}
