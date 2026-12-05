using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Projects.ArchiveProject
{
    [MutationType]
    public class ArchiveProjectMutation
    {
        [Authorize]
        public Task<ProjectNode> ArchiveProjectAsync(
            ArchiveProjectInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] ArchiveProjectHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
