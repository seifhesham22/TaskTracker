using System.Text.Json;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Domain.Entities
{
    public class TaskItem : SoftDeletableEntity
    {
        public const int TitleMaxLength = 200;
        public const int DescriptionMaxLength = 10000;
        public const int MaxStoryPoints = 100;

        public int Number { get; private set; }
        public Guid ProjectId { get; set; }
        public Project Project { get; set; } = null!;
        public Guid BoardId { get; set; }
        public Board Board { get; set; } = null!;
        public Guid ColumnId { get; set; }
        public BoardColumn Column { get; set; } = null!;
        //public Guid TaskTypeId { get; set; }
        //public TaskType TaskType { get; set; } = null!;
        public Guid? ParentTaskId { get; set; }
        public TaskItem? ParentTask { get; set; }
        public Guid? SprintId { get; private set; }
        public string Title { get; private set; } = string.Empty;
        public string? DescriptionJson { get; private set; }
        public TaskPriority? Priority { get; set; }
        public DateTime? StartDate { get; private set; }
        public DateTime? DueDate { get; private set; }
        public decimal? EstimateHours { get; set; }
        public int? StoryPoints { get; private set; }
        public string Position { get; set; } = string.Empty;
        public string Rank { get; private set; } = string.Empty;
        public Guid? CreatedById { get; set; }
        public User? CreatedBy { get; set; }
        public Guid? DeletedById { get; set; }
        public User? DeletedBy { get; set; }

        public ICollection<TaskAssignee> Assignees { get; set; } = [];
        public ICollection<TaskItem> Subtasks { get; set; } = [];
        public ICollection<TaskComment> Comments { get; set; } = [];
        public ICollection<TaskHistoryEntry> History { get; set; } = [];

        private TaskItem()
        {
        }

       
        public TaskItem(
            Guid projectId,
            Guid boardId,
            Guid columnId,
            string title,
            string position,
            TaskPriority? taskPriority = TaskPriority.Medium)
        {
            ProjectId = projectId;
            BoardId = boardId;
            ColumnId = columnId;
            Position = position;
            Priority = taskPriority;
            Rename(title);
        }

        public void Rename(string title)
        {
            var trimmed = title.Trim();

            if (trimmed.Length == 0)
                throw new DomainException("Title cannot be empty or only spaces.");
            if (trimmed.Length > TitleMaxLength)
                throw new DomainException($"Title cannot be longer than {TitleMaxLength} characters.");

            Title = trimmed;
        }

        public void SetDescription(string? text)
        {
            var trimmed = text?.Trim();

            if (trimmed?.Length > DescriptionMaxLength)
                throw new DomainException($"Description cannot be longer than {DescriptionMaxLength} characters.");

            DescriptionJson = string.IsNullOrEmpty(trimmed) ? null : JsonSerializer.Serialize(trimmed);
        }

        public string? GetDescription() =>
            DescriptionJson is null ? null : JsonSerializer.Deserialize<string>(DescriptionJson);

        public void SetStartDate(DateTimeOffset? startDate) => SetDates(DayOf(startDate), DueDate);

        public void SetDueDate(DateTimeOffset? dueDate) => SetDates(StartDate, DayOf(dueDate));

        public void Reschedule(DateTimeOffset? startDate, DateTimeOffset? dueDate) =>
            SetDates(DayOf(startDate), DayOf(dueDate));

        private static DateTime? DayOf(DateTimeOffset? date) =>
            date is DateTimeOffset value ? CalendarDay.Of(value) : null;

        private void SetDates(DateTime? startDate, DateTime? dueDate)
        {
            if (startDate is DateTime start && dueDate is DateTime due && due < start)
                throw new DomainException("The due date cannot be before the start date.");

            StartDate = startDate;
            DueDate = dueDate;
        }

        public void SetStoryPoints(int? storyPoints)
        {
            if (storyPoints is < 0 or > MaxStoryPoints)
                throw new DomainException($"Story points must be between 0 and {MaxStoryPoints}.");

            StoryPoints = storyPoints;
        }

        public bool AssignTo(Guid userId)
        {
            if (Assignees.Any(a => a.UserId == userId))
                return false;

            Assignees.Add(new TaskAssignee(Id, userId));
            return true;
        }

        public bool Unassign(Guid userId)
        {
            var assignee = Assignees.FirstOrDefault(a => a.UserId == userId);
            if (assignee is null)
                return false;

            Assignees.Remove(assignee);
            return true;
        }

        public TaskComment AddComment(Guid authorId, string body)
        {
            var comment = new TaskComment(Id, authorId, body);
            Comments.Add(comment);
            return comment;
        }

        public TaskFields Fields() => new(Title, GetDescription(), Priority, StartDate, DueDate, StoryPoints);

        public bool RecordEdit(TaskFields before, Guid? actorId)
        {
            var entry = new TaskHistoryEntry(Id, actorId);
            entry.Record(TaskHistoryField.Title, before.Title, Title);
            entry.Record(TaskHistoryField.Description, before.Description, GetDescription());
            entry.Record(TaskHistoryField.Priority, TaskHistoryValue.Name(before.Priority), TaskHistoryValue.Name(Priority));
            entry.Record(TaskHistoryField.StartDate, TaskHistoryValue.Day(before.StartDate), TaskHistoryValue.Day(StartDate));
            entry.Record(TaskHistoryField.DueDate, TaskHistoryValue.Day(before.DueDate), TaskHistoryValue.Day(DueDate));
            entry.Record(TaskHistoryField.StoryPoints, TaskHistoryValue.Number(before.StoryPoints), TaskHistoryValue.Number(StoryPoints));
            return AddToHistory(entry);
        }

        public bool RecordStatusChange(ColumnCategory from, ColumnCategory to, Guid? actorId)
        {
            var entry = new TaskHistoryEntry(Id, actorId);
            entry.Record(TaskHistoryField.Status, TaskHistoryValue.Name<ColumnCategory>(from), TaskHistoryValue.Name<ColumnCategory>(to));
            return AddToHistory(entry);
        }

        public void RecordAssigneeAdded(Guid assigneeId, Guid? actorId) =>
            RecordAssignee(TaskHistoryField.AssigneeAdded, assigneeId, actorId);

        public void RecordAssigneeRemoved(Guid assigneeId, Guid? actorId) =>
            RecordAssignee(TaskHistoryField.AssigneeRemoved, assigneeId, actorId);

        private void RecordAssignee(TaskHistoryField field, Guid assigneeId, Guid? actorId)
        {
            var entry = new TaskHistoryEntry(Id, actorId);
            entry.RecordAssignee(field, assigneeId);
            AddToHistory(entry);
        }

        private bool AddToHistory(TaskHistoryEntry entry)
        {
            if (entry.Changes.Count == 0)
                return false;

            History.Add(entry);
            return true;
        }

        public void MoveTo(Guid columnId, string position)
        {
            ColumnId = columnId;
            Position = position;
        }

        public void ChangeRank(string rank)
        {
            if (string.IsNullOrEmpty(rank))
                throw new DomainException("A task's rank cannot be empty.");

            Rank = rank;
        }

        public void Delete(Guid deletedById)
        {
            MarkDeleted();
            DeletedById = deletedById;
        }

        public void JoinSprint(Guid sprintId) => SprintId = sprintId;

        public void LeaveSprint() => SprintId = null;

        public static string ReadableId(string projectKey, int number) => $"{projectKey}-{number}";
    }
}