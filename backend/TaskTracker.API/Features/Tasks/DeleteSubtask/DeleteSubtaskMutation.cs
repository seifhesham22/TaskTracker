using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Tasks.DeleteSubtask
{
    [MutationType]
    public class DeleteSubtaskMutation
    {
        [Authorize]
        public Task<DeleteSubtaskPayload> DeleteSubtaskAsync(
            DeleteSubtaskInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] DeleteSubtaskHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
