using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Sprints.DeleteSprint
{
    [MutationType]
    public class DeleteSprintMutation
    {
        [Authorize]
        public Task<DeleteSprintPayload> DeleteSprintAsync(
            DeleteSprintInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] DeleteSprintHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
