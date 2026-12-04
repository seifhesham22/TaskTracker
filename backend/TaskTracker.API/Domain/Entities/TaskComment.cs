using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Domain.Entities
{
    public class TaskComment : Entity
    {
        public const int BodyMaxLength = 10000;

        public Guid TaskId { get; private set; }
        public TaskItem Task { get; private set; } = null!;
        public Guid AuthorId { get; private set; }
        public User Author { get; private set; } = null!;
        public string Body { get; private set; } = string.Empty;

        private TaskComment()
        {
        }

        public TaskComment(Guid taskId, Guid authorId, string body)
        {
            var trimmed = body.Trim();

            if (trimmed.Length == 0)
                throw new DomainException("Comment cannot be empty or only spaces.");
            if (trimmed.Length > BodyMaxLength)
                throw new DomainException($"Comment cannot be longer than {BodyMaxLength} characters.");

            TaskId = taskId;
            AuthorId = authorId;
            Body = trimmed;
        }
    }
}
