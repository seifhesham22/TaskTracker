using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Domain.Entities
{
    public class Sprint : Entity
    {
        public const int NameMaxLength = 100;
        public const int MaxDurationDays = 30;

        public Guid ProjectId { get; private set; }
        public Project Project { get; private set; } = null!;
        public Guid BoardId { get; private set; }
        public Board Board { get; private set; } = null!;
        public string Name { get; private set; } = string.Empty;
        public int DurationDays { get; private set; }
        public DateTime? StartDate { get; private set; }
        public DateTime? EndDate { get; private set; }
        public DateTime? ClosedAt { get; private set; }
        public Guid? ClosedById { get; private set; }
        public User? ClosedBy { get; private set; }
        public ICollection<SprintTaskResult> Results { get; private set; } = [];

        public bool IsClosed => ClosedAt is not null;

        public SprintStatus Status =>
            IsClosed ? SprintStatus.Closed
            : StartDate is not null ? SprintStatus.Active
            : SprintStatus.Planned;

        private Sprint()
        {
        }

        public Sprint(Guid projectId, Guid boardId, string name, int durationDays)
        {
            var trimmed = name.Trim();

            if (trimmed.Length == 0)
                throw new DomainException("Sprint name cannot be empty or only spaces.");
            if (trimmed.Length > NameMaxLength)
                throw new DomainException($"Sprint name cannot be longer than {NameMaxLength} characters.");
            if (durationDays < 1 || durationDays > MaxDurationDays)
                throw new DomainException($"A sprint must last from 1 to {MaxDurationDays} days.");

            ProjectId = projectId;
            BoardId = boardId;
            Name = trimmed;
            DurationDays = durationDays;
        }

        public void Start(Sprint? activeSprint)
        {
            if (IsClosed)
                throw new DomainException($"Sprint '{Name}' is closed, so it can't start again.");
            if (Status == SprintStatus.Active)
                throw new DomainException($"Sprint '{Name}' has already started.");
            if (activeSprint is { Status: SprintStatus.Active } && activeSprint.Id != Id)
                throw new DomainException(
                    $"Sprint '{activeSprint.Name}' is already active on this board. Close it before you start another one.");

            var today = CalendarDay.Of(DateTimeOffset.UtcNow);
            StartDate = today;
            EndDate = today.AddDays(DurationDays - 1);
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
            if (Status == SprintStatus.Planned)
                throw new DomainException($"Sprint '{Name}' hasn't started yet, so it can't be closed. Start it or delete it.");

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

        public void Delete(IEnumerable<TaskItem> tasks)
        {
            if (IsClosed)
                throw new DomainException($"Sprint '{Name}' is closed, so it can't be deleted. A closed sprint keeps its results.");

            foreach (var task in tasks)
            {
                if (task.SprintId == Id)
                    task.LeaveSprint();
            }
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
