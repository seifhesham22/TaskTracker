using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class SprintTests
{
    private readonly Guid _boardId = Guid.NewGuid();

    [Fact]
    public void A_new_sprint_is_planned_with_a_trimmed_name_its_days_and_no_dates()
    {
        var projectId = Guid.NewGuid();

        var sprint = new Sprint(projectId, _boardId, "  Sprint 3  ", 14);

        Assert.Equal(projectId, sprint.ProjectId);
        Assert.Equal(_boardId, sprint.BoardId);
        Assert.Equal("Sprint 3", sprint.Name);
        Assert.Equal(14, sprint.DurationDays);
        Assert.Equal(SprintStatus.Planned, sprint.Status);
        Assert.Null(sprint.StartDate);
        Assert.Null(sprint.EndDate);
        Assert.False(sprint.IsClosed);
        Assert.Null(sprint.ClosedAt);
        Assert.Null(sprint.ClosedById);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(7)]
    [InlineData(14)]
    [InlineData(30)]
    public void A_sprint_can_last_from_1_to_30_days(int days)
    {
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", days);

        Assert.Equal(days, sprint.DurationDays);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-7)]
    [InlineData(31)]
    [InlineData(int.MaxValue)]
    public void Refuses_a_length_outside_1_to_30_days(int days)
    {
        var error = Assert.Throws<DomainException>(() => new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", days));

        Assert.Equal("A sprint must last from 1 to 30 days.", error.Message);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Refuses_an_empty_name(string name)
    {
        var error = Assert.Throws<DomainException>(() => new Sprint(Guid.NewGuid(), _boardId, name, 14));

        Assert.Equal("Sprint name cannot be empty or only spaces.", error.Message);
    }

    [Fact]
    public void Refuses_a_name_longer_than_100_characters()
    {
        var error = Assert.Throws<DomainException>(() =>
            new Sprint(Guid.NewGuid(), _boardId, new string('x', Sprint.NameMaxLength + 1), 14));

        Assert.Equal("Sprint name cannot be longer than 100 characters.", error.Message);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(7)]
    [InlineData(14)]
    public void Starting_makes_the_sprint_active_from_today_for_its_days(int days)
    {
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", days);
        var dayBefore = DateTime.UtcNow.Date;

        sprint.Start(null);

        Assert.Equal(SprintStatus.Active, sprint.Status);
        Assert.InRange(sprint.StartDate!.Value, dayBefore, DateTime.UtcNow.Date);
        Assert.Equal(DateTimeKind.Utc, sprint.StartDate.Value.Kind);
        Assert.Equal(TimeSpan.Zero, sprint.StartDate.Value.TimeOfDay);
        Assert.Equal(sprint.StartDate.Value.AddDays(days - 1), sprint.EndDate);
        Assert.False(sprint.IsClosed);
    }

    [Fact]
    public void A_started_sprint_cannot_start_again()
    {
        var sprint = StartedSprint();
        var startDate = sprint.StartDate;

        var error = Assert.Throws<DomainException>(() => sprint.Start(null));

        Assert.Equal("Sprint 'Sprint 3' has already started.", error.Message);
        Assert.Equal(startDate, sprint.StartDate);
    }

    [Fact]
    public void A_closed_sprint_cannot_start_again()
    {
        var sprint = StartedSprint();
        sprint.Close(Guid.NewGuid(), []);

        var error = Assert.Throws<DomainException>(() => sprint.Start(null));

        Assert.Equal("Sprint 'Sprint 3' is closed, so it can't start again.", error.Message);
        Assert.Equal(SprintStatus.Closed, sprint.Status);
    }

    [Fact]
    public void A_sprint_cannot_start_while_another_sprint_of_the_board_is_active()
    {
        var active = StartedSprint("Sprint 2");
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", 14);

        var error = Assert.Throws<DomainException>(() => sprint.Start(active));

        Assert.Equal("Sprint 'Sprint 2' is already active on this board. Close it before you start another one.", error.Message);
        Assert.Equal(SprintStatus.Planned, sprint.Status);
        Assert.Null(sprint.StartDate);
        Assert.Null(sprint.EndDate);
    }

    [Fact]
    public void A_closed_sprint_of_the_board_does_not_stop_a_new_one_from_starting()
    {
        var closed = StartedSprint("Sprint 2");
        closed.Close(Guid.NewGuid(), []);
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", 14);

        sprint.Start(closed);

        Assert.Equal(SprintStatus.Active, sprint.Status);
    }

    [Fact]
    public void Closing_keeps_finished_tasks_in_the_sprint_and_takes_the_others_out()
    {
        var sprint = StartedSprint();
        var done = TaskIn(ColumnCategory.Done);
        var inProgress = TaskIn(ColumnCategory.InProgress);
        var cancelled = TaskIn(ColumnCategory.Cancelled);
        var userId = Guid.NewGuid();
        var before = DateTime.UtcNow;

        sprint.Close(userId, [done, inProgress, cancelled]);

        Assert.True(sprint.IsClosed);
        Assert.Equal(SprintStatus.Closed, sprint.Status);
        Assert.InRange(sprint.ClosedAt!.Value, before, DateTime.UtcNow);
        Assert.Equal(userId, sprint.ClosedById);
        Assert.Equal(
            new[] { (done.Id, true), (inProgress.Id, false), (cancelled.Id, false) },
            sprint.Results.Select(r => (r.TaskId, r.Finished)));
        Assert.All(sprint.Results, r => Assert.Equal(sprint.Id, r.SprintId));
        Assert.Equal(ColumnCategory.InProgress, inProgress.Column.Category);
    }

    [Fact]
    public void An_empty_sprint_can_be_closed()
    {
        var sprint = StartedSprint();

        sprint.Close(Guid.NewGuid(), []);

        Assert.True(sprint.IsClosed);
        Assert.Empty(sprint.Results);
    }

    [Fact]
    public void A_planned_sprint_cannot_be_closed()
    {
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", 14);
        var task = TaskIn(ColumnCategory.Done);

        var error = Assert.Throws<DomainException>(() => sprint.Close(Guid.NewGuid(), [task]));

        Assert.Equal("Sprint 'Sprint 3' hasn't started yet, so it can't be closed. Start it or delete it.", error.Message);
        Assert.Equal(SprintStatus.Planned, sprint.Status);
        Assert.Null(sprint.ClosedAt);
        Assert.Empty(sprint.Results);
    }

    [Fact]
    public void A_closed_sprint_cannot_be_closed_again()
    {
        var sprint = StartedSprint();
        var firstUser = Guid.NewGuid();
        sprint.Close(firstUser, []);
        var closedAt = sprint.ClosedAt;

        var error = Assert.Throws<DomainException>(() => sprint.Close(Guid.NewGuid(), [TaskIn(ColumnCategory.Done)]));

        Assert.Equal("Sprint 'Sprint 3' is already closed.", error.Message);
        Assert.Equal(closedAt, sprint.ClosedAt);
        Assert.Equal(firstUser, sprint.ClosedById);
        Assert.Empty(sprint.Results);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Deleting_a_planned_or_active_sprint_sends_its_tasks_back_to_the_backlog(bool started)
    {
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", 14);
        if (started)
            sprint.Start(null);
        var first = TaskIn(ColumnCategory.InProgress);
        var second = TaskIn(ColumnCategory.Done);
        first.JoinSprint(sprint.Id);
        second.JoinSprint(sprint.Id);

        sprint.Delete([first, second]);

        Assert.Null(first.SprintId);
        Assert.Null(second.SprintId);
        Assert.Equal(ColumnCategory.InProgress, first.Column.Category);
        Assert.Empty(sprint.Results);
    }

    [Fact]
    public void Deleting_leaves_tasks_of_other_sprints_where_they_are()
    {
        var sprint = new Sprint(Guid.NewGuid(), _boardId, "Sprint 3", 14);
        var otherSprintId = Guid.NewGuid();
        var elsewhere = TaskIn(ColumnCategory.InProgress);
        elsewhere.JoinSprint(otherSprintId);

        sprint.Delete([elsewhere]);

        Assert.Equal(otherSprintId, elsewhere.SprintId);
    }

    [Fact]
    public void A_closed_sprint_cannot_be_deleted_and_keeps_its_tasks()
    {
        var sprint = StartedSprint();
        var done = TaskIn(ColumnCategory.Done);
        done.JoinSprint(sprint.Id);
        sprint.Close(Guid.NewGuid(), [done]);

        var error = Assert.Throws<DomainException>(() => sprint.Delete([done]));

        Assert.Equal("Sprint 'Sprint 3' is closed, so it can't be deleted. A closed sprint keeps its results.", error.Message);
        Assert.Equal(sprint.Id, done.SprintId);
    }

    private Sprint StartedSprint(string name = "Sprint 3")
    {
        var sprint = new Sprint(Guid.NewGuid(), _boardId, name, 14);
        sprint.Start(null);
        return sprint;
    }

    private static TaskItem TaskIn(ColumnCategory category) =>
        new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Task", "V")
        {
            Column = new BoardColumn { Name = category.ToString(), Category = category, Position = "V" }
        };
}
