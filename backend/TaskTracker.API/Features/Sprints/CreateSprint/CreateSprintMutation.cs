using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Sprints.CreateSprint
{
    [MutationType]
    public class CreateSprintMutation
    {
        [Authorize]
        public Task<SprintNode> CreateSprintAsync(
            CreateSprintInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] CreateSprintHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
