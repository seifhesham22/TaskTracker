using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Shared.Auth;
using TaskTracker.API.Shared.Pagination;

namespace TaskTracker.API.Features.Tasks.GetTaskComments
{
    [QueryType]
    public class GetTaskCommentsQuery
    {
        [Authorize]
        public Task<TaskCommentPage> GetTaskCommentsAsync(
            Guid taskId,
            ClaimsPrincipal claimsPrincipal,
            [Service] GetTaskCommentsHandler handler,
            CancellationToken cancellationToken,
            int page = 1,
            int pageSize = Paging.DefaultPageSize)
            => handler.HandleAsync(taskId, claimsPrincipal.GetUserId(), page, pageSize, cancellationToken);
    }
}
