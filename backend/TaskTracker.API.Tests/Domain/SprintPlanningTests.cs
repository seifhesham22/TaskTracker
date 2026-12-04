using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class SprintPlanningTests
{
    private readonly Project _project = new("Test project", "TES");
    private readonly Guid _boardId = Guid.NewGuid();

    [Fact]
    public void Adding_a_task_puts_it_in_the_sprint()
    {
        var sprint = NewSprint();
        var task = NewTask();

        var added = sprint.AddTask(task, null);

        Assert.True(added);
        Assert.Equal(sprint.Id, task.SprintId);
    }

    [Fact]
    public void Adding_a_task_that_is_already_in_the_sprint_changes_nothing()
    {
        var sprint = NewSprint();
        var task = NewTask();
        sprint.AddTask(task, null);

        var added = sprint.AddTask(task, null);

        Assert.False(added);
        Assert.Equal(sprint.Id, task.SprintId);
    }

    [Fact]
    public void A_task_in_another_open_sprint_is_refused_and_stays_there()
    {
        var current = NewSprint("Sprint 2");
        var sprint = NewSprint();
        var task = NewTask();
        current.AddTask(task, null);

        var error = Assert.Throws<DomainException>(() => sprint.AddTask(task, current));

        Assert.Equal("TES-0 is already in sprint 'Sprint 2'. Remove it from that sprint first.", error.Message);
        Assert.Equal(current.Id, task.SprintId);
    }

    [Fact]
    public void A_finished_task_left_in_a_closed_sprint_can_be_added_to_another_sprint()
    {
        var closed = NewSprint("Sprint 0");
        var sprint = NewSprint();
        var task = NewTask(ColumnCategory.Done);
        closed.AddTask(task, null);
        closed.Start(null);
        closed.Close(Guid.NewGuid(), [task]);

        var added = sprint.AddTask(task, closed);

        Assert.True(added);
        Assert.Equal(sprint.Id, task.SprintId);
        Assert.Equal(new[] { (task.Id, true) }, closed.Results.Select(r => (r.TaskId, r.Finished)));
    }

    [Fact]
    public void A_subtask_is_added_like_any_task()
    {
        var sprint = NewSprint();
        var subtask = NewTask();
        subtask.ParentTaskId = Guid.NewGuid();

        var added = sprint.AddTask(subtask, null);

        Assert.True(added);
        Assert.Equal(sprint.Id, subtask.SprintId);
    }

    [Fact]
    public void A_task_on_another_board_is_refused()
    {
        var sprint = NewSprint();
        var task = new TaskItem(_project.Id, Guid.NewGuid(), Guid.NewGuid(), "Task", "V") { Project = _project };

        var added = Assert.Throws<DomainException>(() => sprint.AddTask(task, null));
        var removed = Assert.Throws<DomainException>(() => sprint.RemoveTask(task));

        Assert.Equal("TES-0 is on another board. A sprint can only have tasks of its own board.", added.Message);
        Assert.Equal(added.Message, removed.Message);
        Assert.Null(task.SprintId);
    }

    [Fact]
    public void Removing_a_task_takes_it_out_of_the_sprint()
    {
        var sprint = NewSprint();
        var task = NewTask();
        sprint.AddTask(task, null);

        var removed = sprint.RemoveTask(task);

        Assert.True(removed);
        Assert.Null(task.SprintId);
    }

    [Fact]
    public void Removing_a_task_that_is_not_in_the_sprint_changes_nothing()
    {
        var other = NewSprint("Sprint 2");
        var sprint = NewSprint();
        var elsewhere = NewTask();
        var nowhere = NewTask();
        other.AddTask(elsewhere, null);

        Assert.False(sprint.RemoveTask(elsewhere));
        Assert.False(sprint.RemoveTask(nowhere));

        Assert.Equal(other.Id, elsewhere.SprintId);
        Assert.Null(nowhere.SprintId);
    }

    [Fact]
    public void Tasks_can_still_be_added_and_removed_after_the_sprint_starts()
    {
        var sprint = NewSprint();
        var first = NewTask();
        var second = NewTask();
        sprint.AddTask(first, null);
        sprint.Start(null);

        var added = sprint.AddTask(second, null);
        var removed = sprint.RemoveTask(first);

        Assert.True(added);
        Assert.True(removed);
        Assert.Equal(sprint.Id, second.SprintId);
        Assert.Null(first.SprintId);
    }

    [Fact]
    public void The_tasks_of_a_closed_sprint_cannot_change()
    {
        var sprint = NewSprint();
        var finished = NewTask(ColumnCategory.Done);
        var waiting = NewTask();
        sprint.AddTask(finished, null);
        sprint.Start(null);
        sprint.Close(Guid.NewGuid(), [finished]);

        var added = Assert.Throws<DomainException>(() => sprint.AddTask(waiting, null));
        var removed = Assert.Throws<DomainException>(() => sprint.RemoveTask(finished));

        Assert.Equal("Sprint 'Sprint 1' is closed, so its tasks can't change.", added.Message);
        Assert.Equal(added.Message, removed.Message);
        Assert.Null(waiting.SprintId);
        Assert.Equal(sprint.Id, finished.SprintId);
    }

    private Sprint NewSprint(string name = "Sprint 1") => new(_project.Id, _boardId, name, 14);

    private TaskItem NewTask(ColumnCategory category = ColumnCategory.Backlog) =>
        new(_project.Id, _boardId, Guid.NewGuid(), "Task", "V")
        {
            Project = _project,
            Column = new BoardColumn { Name = category.ToString(), Category = category, Position = "V" }
        };
}
