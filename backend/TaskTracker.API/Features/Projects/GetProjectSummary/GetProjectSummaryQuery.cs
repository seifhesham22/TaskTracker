using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Projects.GetProjectSummary
{
    [QueryType]
    public class GetProjectSummaryQuery
    {
        [Authorize]
        public Task<ProjectSummaryNode> GetProjectSummaryAsync(
            Guid projectId,
            ClaimsPrincipal claimsPrincipal,
            [Service] GetProjectSummaryHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(projectId, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
