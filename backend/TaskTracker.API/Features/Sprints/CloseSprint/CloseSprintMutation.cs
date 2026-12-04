using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Sprints.CloseSprint
{
    [MutationType]
    public class CloseSprintMutation
    {
        [Authorize]
        public Task<SprintNode> CloseSprintAsync(
            CloseSprintInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] CloseSprintHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
