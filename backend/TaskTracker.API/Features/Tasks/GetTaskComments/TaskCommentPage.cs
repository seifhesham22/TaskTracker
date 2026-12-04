using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetTaskComments
{
    public sealed record TaskCommentPage(IReadOnlyList<TaskCommentNode> Items, int TotalCount, int Page, int PageSize)
    {
        public int TotalPages => Paging.TotalPages(TotalCount, PageSize);
        public bool HasNextPage => Page < TotalPages;
        public bool HasPreviousPage => Page > 1;
    }
}
