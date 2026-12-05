using TaskTracker.API.Domain;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Tests.Domain;

public class TaskHistoryTests
{
    private static readonly DateTimeOffset December1 = new(2026, 12, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset December5 = new(2026, 12, 5, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public void An_edit_records_every_changed_field_with_its_old_and_new_value_in_one_entry()
    {
        var task = NewTask();
        var actorId = Guid.NewGuid();
        var before = task.Fields();

        task.Rename("Login and signup page");
        task.SetDescription("Both forms");
        task.Priority = TaskPriority.High;
        task.Reschedule(December1, December5);
        task.SetStoryPoints(5);

        Assert.True(task.RecordEdit(before, actorId));
        var entry = Assert.Single(task.History);
        Assert.Equal(task.Id, entry.TaskId);
        Assert.Equal(actorId, entry.ActorId);
        Assert.Equal(
            new (TaskHistoryField, string?, string?)[]
            {
                (TaskHistoryField.Title, "Login page", "Login and signup page"),
                (TaskHistoryField.Description, null, "Both forms"),
                (TaskHistoryField.Priority, "MEDIUM", "HIGH"),
                (TaskHistoryField.StartDate, null, "2026-12-01"),
                (TaskHistoryField.DueDate, null, "2026-12-05"),
                (TaskHistoryField.StoryPoints, null, "5")
            },
            entry.Changes.Select(c => (c.Field, c.OldValue, c.NewValue)));
        Assert.All(entry.Changes, c => Assert.Null(c.AssigneeId));
        Assert.All(entry.Changes, c => Assert.Equal(entry.Id, c.EntryId));
    }

    [Fact]
    public void An_edit_records_only_the_fields_that_changed()
    {
        var task = NewTask();
        task.Reschedule(December1, December5);
        var before = task.Fields();

        task.Rename("Login page");
        task.SetDueDate(null);

        Assert.True(task.RecordEdit(before, Guid.NewGuid()));
        var change = Assert.Single(Assert.Single(task.History).Changes);
        Assert.Equal((TaskHistoryField.DueDate, "2026-12-05", null), (change.Field, change.OldValue, change.NewValue));
    }

    [Fact]
    public void An_edit_that_changes_nothing_records_nothing()
    {
        var task = NewTask();
        task.SetDescription("Both forms");
        task.Reschedule(December1, December5);
        var before = task.Fields();

        task.Rename("  Login page  ");
        task.SetDescription(" Both forms ");
        task.Priority = TaskPriority.Medium;
        task.Reschedule(December1.AddHours(9), December5.AddHours(23));
        task.SetStoryPoints(null);

        Assert.False(task.RecordEdit(before, Guid.NewGuid()));
        Assert.Empty(task.History);
    }

    [Fact]
    public void Clearing_a_value_records_the_old_value_and_null()
    {
        var task = NewTask();
        task.SetDescription("Both forms");
        task.SetStoryPoints(8);
        var before = task.Fields();

        task.SetDescription("   ");
        task.Priority = null;
        task.SetStoryPoints(null);

        Assert.True(task.RecordEdit(before, Guid.NewGuid()));
        Assert.Equal(
            new (TaskHistoryField, string?, string?)[]
            {
                (TaskHistoryField.Description, "Both forms", null),
                (TaskHistoryField.Priority, "MEDIUM", null),
                (TaskHistoryField.StoryPoints, "8", null)
            },
            Assert.Single(task.History).Changes.Select(c => (c.Field, c.OldValue, c.NewValue)));
    }

    [Fact]
    public void A_status_change_records_the_old_and_new_status()
    {
        var task = NewTask();
        var actorId = Guid.NewGuid();

        Assert.True(task.RecordStatusChange(ColumnCategory.ToDo, ColumnCategory.InProgress, actorId));

        var entry = Assert.Single(task.History);
        Assert.Equal(actorId, entry.ActorId);
        var change = Assert.Single(entry.Changes);
        Assert.Equal((TaskHistoryField.Status, "TO_DO", "IN_PROGRESS"), (change.Field, change.OldValue, change.NewValue));
    }

    [Fact]
    public void A_move_between_columns_with_the_same_status_records_nothing()
    {
        var task = NewTask();

        Assert.False(task.RecordStatusChange(ColumnCategory.InProgress, ColumnCategory.InProgress, Guid.NewGuid()));

        Assert.Empty(task.History);
    }

    [Fact]
    public void Adding_and_removing_an_assignee_records_who_without_values()
    {
        var task = NewTask();
        var actorId = Guid.NewGuid();
        var assigneeId = Guid.NewGuid();

        task.RecordAssigneeAdded(assigneeId, actorId);
        task.RecordAssigneeRemoved(assigneeId, actorId);

        Assert.Equal(2, task.History.Count);
        Assert.All(task.History, e => Assert.Equal(actorId, e.ActorId));
        Assert.Equal(
            new (TaskHistoryField, string?, string?, Guid?)[]
            {
                (TaskHistoryField.AssigneeAdded, null, null, assigneeId),
                (TaskHistoryField.AssigneeRemoved, null, null, assigneeId)
            },
            task.History.Select(e => Assert.Single(e.Changes)).Select(c => (c.Field, c.OldValue, c.NewValue, c.AssigneeId)));
    }

    [Fact]
    public void A_change_made_by_the_system_has_no_actor()
    {
        var task = NewTask();

        task.RecordStatusChange(ColumnCategory.InProgress, ColumnCategory.Done, null);

        Assert.Null(Assert.Single(task.History).ActorId);
    }

    [Fact]
    public void An_entry_keeps_one_change_per_field()
    {
        var entry = new TaskHistoryEntry(Guid.NewGuid(), Guid.NewGuid());

        Assert.True(entry.Record(TaskHistoryField.Title, "A", "B"));
        Assert.False(entry.Record(TaskHistoryField.Title, "B", "C"));
        Assert.False(entry.Record(TaskHistoryField.Status, "DONE", "DONE"));
        Assert.True(entry.RecordAssignee(TaskHistoryField.AssigneeAdded, Guid.NewGuid()));
        Assert.False(entry.RecordAssignee(TaskHistoryField.AssigneeAdded, Guid.NewGuid()));

        Assert.Equal(
            new (TaskHistoryField, string?, string?)[] { (TaskHistoryField.Title, "A", "B"), (TaskHistoryField.AssigneeAdded, null, null) },
            entry.Changes.Select(c => (c.Field, c.OldValue, c.NewValue)));
    }

    [Theory]
    [InlineData(TaskHistoryField.Title)]
    [InlineData(TaskHistoryField.Status)]
    [InlineData(TaskHistoryField.DueDate)]
    public void Only_an_assignee_change_can_name_an_assignee(TaskHistoryField field)
    {
        var entry = new TaskHistoryEntry(Guid.NewGuid(), Guid.NewGuid());

        Assert.Throws<ArgumentOutOfRangeException>(() => entry.RecordAssignee(field, Guid.NewGuid()));
        Assert.Empty(entry.Changes);
    }

    [Theory]
    [InlineData(ColumnCategory.Backlog, "BACKLOG")]
    [InlineData(ColumnCategory.ToDo, "TO_DO")]
    [InlineData(ColumnCategory.InProgress, "IN_PROGRESS")]
    [InlineData(ColumnCategory.Done, "DONE")]
    [InlineData(ColumnCategory.Cancelled, "CANCELLED")]
    public void A_status_is_written_like_the_api_writes_it(ColumnCategory status, string expected)
    {
        Assert.Equal(expected, TaskHistoryValue.Name<ColumnCategory>(status));
    }

    [Theory]
    [InlineData(TaskPriority.Low, "LOW")]
    [InlineData(TaskPriority.Medium, "MEDIUM")]
    [InlineData(TaskPriority.High, "HIGH")]
    [InlineData(TaskPriority.Critical, "CRITICAL")]
    public void A_priority_is_written_like_the_api_writes_it(TaskPriority priority, string expected)
    {
        Assert.Equal(expected, TaskHistoryValue.Name<TaskPriority>(priority));
    }

    [Fact]
    public void Days_and_numbers_are_written_the_same_way_on_every_machine()
    {
        Assert.Equal("2026-12-05", TaskHistoryValue.Day(new DateTime(2026, 12, 5, 0, 0, 0, DateTimeKind.Utc)));
        Assert.Equal("0", TaskHistoryValue.Number(0));
        Assert.Equal("100", TaskHistoryValue.Number(100));
        Assert.Null(TaskHistoryValue.Day(null));
        Assert.Null(TaskHistoryValue.Number(null));
        Assert.Null(TaskHistoryValue.Name<TaskPriority>(null));
    }

    private static TaskItem NewTask() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Login page", "V");
}
