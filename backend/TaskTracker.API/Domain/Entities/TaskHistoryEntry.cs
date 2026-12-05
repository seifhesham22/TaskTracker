using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Entities
{
    public class TaskHistoryEntry : Entity
    {
        public const int RetentionDays = 90;

        public Guid TaskId { get; private set; }
        public TaskItem Task { get; private set; } = null!;
        public Guid? ActorId { get; private set; }
        public User? Actor { get; private set; }
        public ICollection<TaskFieldChange> Changes { get; private set; } = [];

        private TaskHistoryEntry()
        {
        }

        public TaskHistoryEntry(Guid taskId, Guid? actorId)
        {
            TaskId = taskId;
            ActorId = actorId;
        }

        public bool Record(TaskHistoryField field, string? oldValue, string? newValue)
        {
            if (oldValue == newValue || Changes.Any(c => c.Field == field))
                return false;

            Changes.Add(new TaskFieldChange(Id, field, oldValue, newValue, null));
            return true;
        }

        public bool RecordAssignee(TaskHistoryField field, Guid assigneeId)
        {
            if (field is not (TaskHistoryField.AssigneeAdded or TaskHistoryField.AssigneeRemoved))
                throw new ArgumentOutOfRangeException(nameof(field), field, "Only assignee changes name an assignee.");

            if (Changes.Any(c => c.Field == field))
                return false;

            Changes.Add(new TaskFieldChange(Id, field, null, null, assigneeId));
            return true;
        }
    }
}
