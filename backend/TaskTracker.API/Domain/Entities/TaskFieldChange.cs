using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Entities
{
    public class TaskFieldChange : Entity
    {
        public Guid EntryId { get; private set; }
        public TaskHistoryEntry Entry { get; private set; } = null!;
        public TaskHistoryField Field { get; private set; }
        public string? OldValue { get; private set; }
        public string? NewValue { get; private set; }
        public Guid? AssigneeId { get; private set; }
        public User? Assignee { get; private set; }

        private TaskFieldChange()
        {
        }

        public TaskFieldChange(Guid entryId, TaskHistoryField field, string? oldValue, string? newValue, Guid? assigneeId)
        {
            EntryId = entryId;
            Field = field;
            OldValue = oldValue;
            NewValue = newValue;
            AssigneeId = assigneeId;
        }
    }
}
