using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class SprintTests
{
    private static readonly DateTimeOffset December7 = new(2026, 12, 7, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset December20 = new(2026, 12, 20, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public void A_new_sprint_is_open_with_a_trimmed_name_and_its_days()
    {
        var projectId = Guid.NewGuid();
        var boardId = Guid.NewGuid();

        var sprint = new Sprint(projectId, boardId, "  Sprint 3  ", December7, December20);

        Assert.Equal(projectId, sprint.ProjectId);
        Assert.Equal(boardId, sprint.BoardId);
        Assert.Equal("Sprint 3", sprint.Name);
        Assert.Equal(December7.UtcDateTime, sprint.StartDate);
        Assert.Equal(December20.UtcDateTime, sprint.EndDate);
        Assert.False(sprint.IsClosed);
        Assert.Null(sprint.ClosedAt);
        Assert.Null(sprint.ClosedById);
    }

    [Fact]
    public void Keeps_the_day_written_in_any_offset_as_midnight_UTC()
    {
        var sprint = new Sprint(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Sprint 3",
            new DateTimeOffset(2026, 12, 7, 0, 0, 0, TimeSpan.FromHours(7)),
            new DateTimeOffset(2026, 12, 20, 21, 30, 0, TimeSpan.FromHours(-8)));

        Assert.Equal(new DateTime(2026, 12, 7, 0, 0, 0, DateTimeKind.Utc), sprint.StartDate);
        Assert.Equal(new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc), sprint.EndDate);
        Assert.Equal(DateTimeKind.Utc, sprint.StartDate.Kind);
    }

    [Fact]
    public void A_sprint_can_start_and_end_on_the_same_day()
    {
        var sprint = new Sprint(Guid.NewGuid(), Guid.NewGuid(), "One day", December7, December7.AddHours(23));

        Assert.Equal(sprint.StartDate, sprint.EndDate);
    }

    [Fact]
    public void Refuses_an_end_date_before_the_start_date()
    {
        var error = Assert.Throws<DomainException>(() => new Sprint(Guid.NewGuid(), Guid.NewGuid(), "Sprint 3", December20, December7));

        Assert.Equal("The end date cannot be before the start date.", error.Message);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Refuses_an_empty_name(string name)
    {
        var error = Assert.Throws<DomainException>(() => new Sprint(Guid.NewGuid(), Guid.NewGuid(), name, December7, December20));

        Assert.Equal("Sprint name cannot be empty or only spaces.", error.Message);
    }

    [Fact]
    public void Refuses_a_name_longer_than_100_characters()
    {
        var error = Assert.Throws<DomainException>(() =>
            new Sprint(Guid.NewGuid(), Guid.NewGuid(), new string('x', Sprint.NameMaxLength + 1), December7, December20));

        Assert.Equal("Sprint name cannot be longer than 100 characters.", error.Message);
    }

    [Fact]
    public void Closing_keeps_finished_tasks_in_the_sprint_and_takes_the_others_out()
    {
        var sprint = new Sprint(Guid.NewGuid(), Guid.NewGuid(), "Sprint 3", December7, December20);
        var done = TaskIn(ColumnCategory.Done);
        var inProgress = TaskIn(ColumnCategory.InProgress);
        var cancelled = TaskIn(ColumnCategory.Cancelled);
        var userId = Guid.NewGuid();
        var before = DateTime.UtcNow;

        sprint.Close(userId, [done, inProgress, cancelled]);

        Assert.True(sprint.IsClosed);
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
        var sprint = new Sprint(Guid.NewGuid(), Guid.NewGuid(), "Sprint 3", December7, December20);

        sprint.Close(Guid.NewGuid(), []);

        Assert.True(sprint.IsClosed);
        Assert.Empty(sprint.Results);
    }

    [Fact]
    public void A_closed_sprint_cannot_be_closed_again()
    {
        var sprint = new Sprint(Guid.NewGuid(), Guid.NewGuid(), "Sprint 3", December7, December20);
        var firstUser = Guid.NewGuid();
        sprint.Close(firstUser, []);
        var closedAt = sprint.ClosedAt;

        var error = Assert.Throws<DomainException>(() => sprint.Close(Guid.NewGuid(), [TaskIn(ColumnCategory.Done)]));

        Assert.Equal("Sprint 'Sprint 3' is already closed.", error.Message);
        Assert.Equal(closedAt, sprint.ClosedAt);
        Assert.Equal(firstUser, sprint.ClosedById);
        Assert.Empty(sprint.Results);
    }

    private static TaskItem TaskIn(ColumnCategory category) =>
        new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Task", "V")
        {
            Column = new BoardColumn { Name = category.ToString(), Category = category, Position = "V" }
        };
}
