using System.Security.Claims;
using HotChocolate.Authorization;
using TaskTracker.API.Features.Tasks.GetTaskComments;
using TaskTracker.API.Shared.Auth;

namespace TaskTracker.API.Features.Tasks.AddTaskComment
{
    [MutationType]
    public class AddTaskCommentMutation
    {
        [Authorize]
        public Task<TaskCommentNode> AddTaskCommentAsync(
            AddTaskCommentInput input,
            ClaimsPrincipal claimsPrincipal,
            [Service] AddTaskCommentHandler handler,
            CancellationToken cancellationToken)
            => handler.HandleAsync(input, claimsPrincipal.GetUserId(), cancellationToken);
    }
}
