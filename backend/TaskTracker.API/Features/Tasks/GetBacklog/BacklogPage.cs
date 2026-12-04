using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetBacklog
{
    public sealed record BacklogPage(IReadOnlyList<TaskNode> Items, int TotalCount, int Page, int PageSize)
    {
        public int TotalPages => Paging.TotalPages(TotalCount, PageSize);
        public bool HasNextPage => Page < TotalPages;
        public bool HasPreviousPage => Page > 1;
    }
}
