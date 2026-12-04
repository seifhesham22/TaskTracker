using System.Globalization;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class TaskItemDatesTests
{
    private static readonly DateTimeOffset November2 = new(2026, 11, 2, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset November5 = new(2026, 11, 5, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset November10 = new(2026, 11, 10, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset November12 = new(2026, 11, 12, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public void A_due_date_before_the_saved_start_date_is_refused_and_nothing_changes()
    {
        var task = NewTask();
        task.Reschedule(November5, November10);

        var error = Assert.Throws<DomainException>(() => task.SetDueDate(November2));

        Assert.Equal("The due date cannot be before the start date.", error.Message);
        Assert.Equal(November5.UtcDateTime, task.StartDate);
        Assert.Equal(November10.UtcDateTime, task.DueDate);
    }

    [Fact]
    public void A_start_date_after_the_saved_due_date_is_refused_and_nothing_changes()
    {
        var task = NewTask();
        task.Reschedule(November2, November5);

        var error = Assert.Throws<DomainException>(() => task.SetStartDate(November10));

        Assert.Equal("The due date cannot be before the start date.", error.Message);
        Assert.Equal(November2.UtcDateTime, task.StartDate);
        Assert.Equal(November5.UtcDateTime, task.DueDate);
    }

    [Fact]
    public void Changing_one_date_keeps_the_other_one()
    {
        var task = NewTask();
        task.Reschedule(November2, November10);

        task.SetDueDate(November12);

        Assert.Equal(November2.UtcDateTime, task.StartDate);
        Assert.Equal(November12.UtcDateTime, task.DueDate);
    }

    [Fact]
    public void Rescheduling_can_move_both_dates_past_the_old_due_date()
    {
        var task = NewTask();
        task.Reschedule(November2, November5);

        task.Reschedule(November10, November12);

        Assert.Equal(November10.UtcDateTime, task.StartDate);
        Assert.Equal(November12.UtcDateTime, task.DueDate);
    }

    [Fact]
    public void Clearing_the_start_date_allows_any_due_date()
    {
        var task = NewTask();
        task.Reschedule(November5, November10);

        task.SetStartDate(null);
        task.SetDueDate(November2);

        Assert.Null(task.StartDate);
        Assert.Equal(November2.UtcDateTime, task.DueDate);
    }

    [Theory]
    [InlineData("2026-11-05T00:00:00Z")]
    [InlineData("2026-11-05T15:30:00Z")]
    [InlineData("2026-11-05T00:00:00+07:00")]
    [InlineData("2026-11-05T00:00:00+12:00")]
    [InlineData("2026-11-05T23:30:00-08:00")]
    public void A_date_is_saved_as_the_day_it_was_written_at_midnight_UTC(string sent)
    {
        var task = NewTask();
        var date = DateTimeOffset.Parse(sent, CultureInfo.InvariantCulture);

        task.Reschedule(date, date);

        Assert.Equal(new DateTime(2026, 11, 5, 0, 0, 0, DateTimeKind.Utc), task.StartDate);
        Assert.Equal(DateTimeKind.Utc, task.StartDate!.Value.Kind);
        Assert.Equal(new DateTime(2026, 11, 5, 0, 0, 0, DateTimeKind.Utc), task.DueDate);
    }

    [Fact]
    public void Changing_one_date_saves_it_as_its_day_too()
    {
        var task = NewTask();
        task.Reschedule(November2, November10);

        task.SetStartDate(new DateTimeOffset(2026, 11, 5, 18, 45, 0, TimeSpan.Zero));
        task.SetDueDate(new DateTimeOffset(2026, 11, 12, 0, 0, 0, TimeSpan.FromHours(7)));

        Assert.Equal(November5.UtcDateTime, task.StartDate);
        Assert.Equal(November12.UtcDateTime, task.DueDate);
    }

    [Fact]
    public void Start_and_due_on_the_same_day_make_a_one_day_task_whatever_the_times_sent()
    {
        var task = NewTask();

        task.Reschedule(
            new DateTimeOffset(2026, 11, 5, 18, 0, 0, TimeSpan.Zero),
            new DateTimeOffset(2026, 11, 5, 9, 0, 0, TimeSpan.Zero));

        Assert.Equal(November5.UtcDateTime, task.StartDate);
        Assert.Equal(November5.UtcDateTime, task.DueDate);
    }

    [Fact]
    public void A_due_date_written_on_the_start_day_in_another_offset_is_on_the_same_day()
    {
        var task = NewTask();

        task.Reschedule(November5, new DateTimeOffset(2026, 11, 5, 1, 0, 0, TimeSpan.FromHours(7)));

        Assert.Equal(task.StartDate, task.DueDate);
    }

    [Fact]
    public void A_due_date_on_the_day_before_the_start_is_refused_whatever_the_offset()
    {
        var task = NewTask();

        var error = Assert.Throws<DomainException>(() =>
            task.Reschedule(November5, new DateTimeOffset(2026, 11, 4, 23, 0, 0, TimeSpan.FromHours(-8))));

        Assert.Equal("The due date cannot be before the start date.", error.Message);
        Assert.Null(task.StartDate);
        Assert.Null(task.DueDate);
    }

    private static TaskItem NewTask() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "A task", "V");
}
