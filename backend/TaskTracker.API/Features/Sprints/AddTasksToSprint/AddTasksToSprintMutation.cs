using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Sprints.AddTasksToSprint
{
    [MutationType]
    public class AddTasksToSprintMutation
    {
        [Authorize]
        public Task<SprintNode> AddTasksToSprintAsync(
            AddTasksToSprintInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] AddTasksToSprintHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
