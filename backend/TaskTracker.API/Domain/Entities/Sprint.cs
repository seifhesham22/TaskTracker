using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Domain.Entities
{
    public class Sprint : Entity
    {
        public const int NameMaxLength = 100;

        public Guid ProjectId { get; private set; }
        public Project Project { get; private set; } = null!;
        public string Name { get; private set; } = string.Empty;
        public DateTime StartDate { get; private set; }
        public DateTime EndDate { get; private set; }
        public DateTime? ClosedAt { get; private set; }
        public Guid? ClosedById { get; private set; }
        public User? ClosedBy { get; private set; }
        public ICollection<SprintTaskResult> Results { get; private set; } = [];

        public bool IsClosed => ClosedAt is not null;

        private Sprint()
        {
        }

        public Sprint(Guid projectId, string name, DateTimeOffset startDate, DateTimeOffset endDate)
        {
            var trimmed = name.Trim();

            if (trimmed.Length == 0)
                throw new DomainException("Sprint name cannot be empty or only spaces.");
            if (trimmed.Length > NameMaxLength)
                throw new DomainException($"Sprint name cannot be longer than {NameMaxLength} characters.");

            var start = CalendarDay.Of(startDate);
            var end = CalendarDay.Of(endDate);

            if (end < start)
                throw new DomainException("The end date cannot be before the start date.");

            ProjectId = projectId;
            Name = trimmed;
            StartDate = start;
            EndDate = end;
        }

        public void Close(Guid closedById, IEnumerable<TaskItem> tasks)
        {
            if (IsClosed)
                throw new DomainException($"Sprint '{Name}' is already closed.");

            foreach (var task in tasks)
            {
                var finished = task.Column.Category == ColumnCategory.Done;
                Results.Add(new SprintTaskResult(Id, task.Id, finished));

                if (!finished)
                    task.LeaveSprint();
            }

            ClosedAt = DateTime.UtcNow;
            ClosedById = closedById;
        }
    }
}
