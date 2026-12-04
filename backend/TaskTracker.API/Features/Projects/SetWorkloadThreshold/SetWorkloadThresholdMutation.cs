using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Projects.SetWorkloadThreshold
{
    [MutationType]
    public class SetWorkloadThresholdMutation
    {
        [Authorize]
        public Task<ProjectWorkloadNode> SetWorkloadThresholdAsync(
            SetWorkloadThresholdInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] SetWorkloadThresholdHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
