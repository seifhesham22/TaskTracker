using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Projects.RestoreProject
{
    [MutationType]
    public class RestoreProjectMutation
    {
        [Authorize]
        public Task<ProjectNode> RestoreProjectAsync(
            RestoreProjectInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] RestoreProjectHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
