using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Domain.Entities
{
    public class Sprint : Entity
    {
        public const int NameMaxLength = 100;

        public Guid ProjectId { get; private set; }
        public Project Project { get; private set; } = null!;
        public Guid BoardId { get; private set; }
        public Board Board { get; private set; } = null!;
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

        public Sprint(Guid projectId, Guid boardId, string name, DateTimeOffset startDate, DateTimeOffset endDate)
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
            BoardId = boardId;
            Name = trimmed;
            StartDate = start;
            EndDate = end;
        }

        public void EnsureOpen()
        {
            if (IsClosed)
                throw new DomainException($"Sprint '{Name}' is closed, so its tasks can't change.");
        }

        public bool AddTask(TaskItem task, Sprint? currentSprint)
        {
            EnsureOpen();
            EnsureSameBoard(task);

            if (task.SprintId == Id)
                return false;

            if (currentSprint is { IsClosed: false })
                throw new DomainException(
                    $"{ReadableId(task)} is already in sprint '{currentSprint.Name}'. Remove it from that sprint first.");

            task.JoinSprint(Id);
            return true;
        }

        public bool RemoveTask(TaskItem task)
        {
            EnsureOpen();
            EnsureSameBoard(task);

            if (task.SprintId != Id)
                return false;

            task.LeaveSprint();
            return true;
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

        private void EnsureSameBoard(TaskItem task)
        {
            if (task.BoardId != BoardId)
                throw new DomainException(
                    $"{ReadableId(task)} is on another board. A sprint can only have tasks of its own board.");
        }

        private static string ReadableId(TaskItem task) => TaskItem.ReadableId(task.Project.Key, task.Number);
    }
}
