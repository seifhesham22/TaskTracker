using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Shared.Auth;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetTaskHistory
{
    [QueryType]
    public class GetTaskHistoryQuery
    {
        [Authorize]
        public Task<TaskHistoryPage> GetTaskHistoryAsync(
            Guid taskId,
            ClaimsPrincipal claimsPrincipal,
            [Service] GetTaskHistoryHandler handler,
            CancellationToken cancellationToken,
            int page = 1,
            int pageSize = Paging.DefaultPageSize)
            => handler.HandleAsync(taskId, claimsPrincipal.GetUserId(), page, pageSize, cancellationToken);
    }
}
