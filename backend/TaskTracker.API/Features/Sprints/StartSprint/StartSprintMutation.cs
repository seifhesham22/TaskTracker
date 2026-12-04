using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Sprints.StartSprint
{
    [MutationType]
    public class StartSprintMutation
    {
        [Authorize]
        public Task<SprintNode> StartSprintAsync(
            StartSprintInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] StartSprintHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
