using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Users.Nodes;

namespace TaskTracker.API.Features.Tasks.GetTaskComments
{
    public static class TaskCommentQueries
    {
        public static IQueryable<TaskComment> InOrder(this IQueryable<TaskComment> comments) =>
            comments.OrderBy(c => c.CreatedAt).ThenBy(c => c.Id);

        public static IQueryable<TaskCommentNode> ToNodes(this IQueryable<TaskComment> comments) =>
            comments.Select(c => new TaskCommentNode(c.Id, c.TaskId, c.Body, c.CreatedAt, new UserNode(c.AuthorId, c.Author.Email!)));
    }
}
