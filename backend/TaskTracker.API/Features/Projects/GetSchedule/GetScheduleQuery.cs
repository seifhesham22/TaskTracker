using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Projects.GetSchedule
{
    [QueryType]
    public class GetScheduleQuery
    {
        [Authorize]
        public Task<ProjectScheduleNode> GetScheduleAsync(
            Guid projectId,
            ClaimsPrincipal claimsPrincipal,
            [Service] GetScheduleHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(projectId, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
