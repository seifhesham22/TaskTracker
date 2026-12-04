using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Sprints.RemoveTasksFromSprint
{
    [MutationType]
    public class RemoveTasksFromSprintMutation
    {
        [Authorize]
        public Task<SprintNode> RemoveTasksFromSprintAsync(
            RemoveTasksFromSprintInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] RemoveTasksFromSprintHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
