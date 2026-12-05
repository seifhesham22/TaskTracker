using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Forecasting;

namespace TaskTracker.API.Tests.Domain;

public class ForecastCalculatorTests
{
    private static readonly DateTime Today = Day(5);

    [Fact]
    public void A_project_without_tasks_has_no_open_tasks_and_no_finish_date()
    {
        var forecast = Calculate([]);

        Assert.Equal(ForecastStatus.NoOpenTasks, forecast.Status);
        Assert.Null(forecast.FinishDate);
        Assert.Null(forecast.FinishTaskId);
        Assert.Equal(0, forecast.OpenTaskCount);
        Assert.Empty(forecast.MissingDates);
        Assert.Empty(forecast.OverdueTaskIds);
        Assert.Empty(forecast.Delays);
    }

    [Fact]
    public void Done_and_cancelled_tasks_are_not_open_work_even_without_dates()
    {
        var forecast = Calculate([
            Task(null, null, ColumnCategory.Done),
            Task(Day(1), Day(2), ColumnCategory.Cancelled)]);

        Assert.Equal(ForecastStatus.NoOpenTasks, forecast.Status);
        Assert.Null(forecast.FinishDate);
        Assert.Equal(0, forecast.OpenTaskCount);
        Assert.Empty(forecast.MissingDates);
    }

    [Fact]
    public void With_every_open_task_dated_the_finish_is_the_latest_due_day_and_names_that_task()
    {
        var backlog = Task(Day(1), Day(9), ColumnCategory.Backlog);
        var toDo = Task(Day(3), Day(14), ColumnCategory.ToDo);
        var inProgress = Task(Day(2), Day(6), ColumnCategory.InProgress);
        var done = Task(Day(1), Day(30), ColumnCategory.Done);

        var forecast = Calculate([backlog, toDo, inProgress, done]);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(14), forecast.FinishDate);
        Assert.Equal(toDo.Id, forecast.FinishTaskId);
        Assert.Equal(3, forecast.OpenTaskCount);
        Assert.Empty(forecast.MissingDates);
        Assert.Empty(forecast.Delays);
    }

    [Fact]
    public void Tasks_ending_on_the_same_last_day_name_the_first_one_in_the_given_order()
    {
        var first = Task(Day(1), Day(10));
        var second = Task(Day(4), Day(10));

        var forecast = Calculate([first, second]);

        Assert.Equal(first.Id, forecast.FinishTaskId);
    }

    [Fact]
    public void A_blocked_task_planned_before_its_blocker_ends_is_pushed_after_it_and_keeps_its_length()
    {
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(8), Day(12));

        var forecast = Calculate([blocker, blocked], (blocker, blocked));

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(15), forecast.FinishDate);
        Assert.Equal(blocked.Id, forecast.FinishTaskId);
        var delay = Assert.Single(forecast.Delays);
        Assert.Equal(new TaskDelay(blocked.Id, blocker.Id, Day(11), Day(15)), delay);
    }

    [Fact]
    public void A_one_day_task_stays_one_day_when_it_is_pushed()
    {
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(5), Day(5));

        var forecast = Calculate([blocker, blocked], (blocker, blocked));

        Assert.Equal(new TaskDelay(blocked.Id, blocker.Id, Day(11), Day(11)), Assert.Single(forecast.Delays));
        Assert.Equal(Day(11), forecast.FinishDate);
    }

    [Fact]
    public void A_blocked_task_that_starts_after_its_blocker_ends_is_not_moved()
    {
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(11), Day(12));

        var forecast = Calculate([blocker, blocked], (blocker, blocked));

        Assert.Empty(forecast.Delays);
        Assert.Equal(Day(12), forecast.FinishDate);
    }

    [Fact]
    public void A_task_that_starts_on_the_day_its_blocker_ends_is_pushed_one_day()
    {
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(10), Day(12));

        var forecast = Calculate([blocker, blocked], (blocker, blocked));

        Assert.Equal(new TaskDelay(blocked.Id, blocker.Id, Day(11), Day(13)), Assert.Single(forecast.Delays));
    }

    [Fact]
    public void Pushes_carry_down_a_chain_of_dependencies()
    {
        var first = Task(Day(1), Day(10));
        var second = Task(Day(5), Day(8));
        var third = Task(Day(9), Day(9));

        var forecast = Calculate([third, second, first], (first, second), (second, third));

        Assert.Equal(
            new[]
            {
                new TaskDelay(third.Id, second.Id, Day(15), Day(15)),
                new TaskDelay(second.Id, first.Id, Day(11), Day(14))
            },
            forecast.Delays);
        Assert.Equal(Day(15), forecast.FinishDate);
        Assert.Equal(third.Id, forecast.FinishTaskId);
    }

    [Fact]
    public void With_several_blockers_the_one_that_ends_last_sets_the_start()
    {
        var early = Task(Day(1), Day(10));
        var late = Task(Day(1), Day(12));
        var blocked = Task(Day(1), Day(3));

        var forecast = Calculate([early, late, blocked], (early, blocked), (late, blocked));

        Assert.Equal(new TaskDelay(blocked.Id, late.Id, Day(13), Day(15)), Assert.Single(forecast.Delays));
    }

    [Fact]
    public void Blockers_that_end_on_the_same_day_name_the_first_one_in_the_given_order()
    {
        var first = Task(Day(1), Day(10));
        var second = Task(Day(2), Day(10));
        var blocked = Task(Day(1), Day(3));

        var forecast = Calculate([first, second, blocked], (second, blocked), (first, blocked));

        Assert.Equal(first.Id, Assert.Single(forecast.Delays).BlockedById);
    }

    [Theory]
    [InlineData(ColumnCategory.Done)]
    [InlineData(ColumnCategory.Cancelled)]
    public void A_blocker_that_is_done_or_cancelled_pushes_nothing(ColumnCategory status)
    {
        var blocker = Task(Day(1), Day(20), status);
        var blocked = Task(Day(1), Day(3));

        var forecast = Calculate([blocker, blocked], (blocker, blocked));

        Assert.Empty(forecast.Delays);
        Assert.Equal(Day(3), forecast.FinishDate);
    }

    [Fact]
    public void An_open_task_missing_a_date_makes_the_forecast_incomplete_and_says_which_dates_are_missing()
    {
        var dated = Task(Day(1), Day(30));
        var noStart = Task(null, Day(9));
        var noDue = Task(Day(2), null);
        var none = Task(null, null);

        var forecast = Calculate([dated, noStart, noDue, none]);

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Null(forecast.FinishDate);
        Assert.Null(forecast.FinishTaskId);
        Assert.Equal(4, forecast.OpenTaskCount);
        Assert.Equal(new[] { noStart.Id, noDue.Id, none.Id }, forecast.MissingDates.Select(m => m.TaskId));
        Assert.Equal(new[] { TaskDateField.StartDate }, forecast.MissingDates[0].Missing);
        Assert.Equal(new[] { TaskDateField.DueDate }, forecast.MissingDates[1].Missing);
        Assert.Equal(new[] { TaskDateField.StartDate, TaskDateField.DueDate }, forecast.MissingDates[2].Missing);
    }

    [Fact]
    public void An_incomplete_forecast_still_lists_what_it_can_work_out()
    {
        var undated = Task(null, null);
        var afterUndated = Task(Day(1), Day(3));
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(8), Day(9));

        var forecast = Calculate([undated, afterUndated, blocker, blocked], (undated, afterUndated), (blocker, blocked));

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Equal(undated.Id, Assert.Single(forecast.MissingDates).TaskId);
        Assert.Equal(new TaskDelay(blocked.Id, blocker.Id, Day(11), Day(12)), Assert.Single(forecast.Delays));
        Assert.Equal(new[] { afterUndated.Id }, forecast.OverdueTaskIds);
    }

    [Fact]
    public void Overdue_open_tasks_are_flagged_and_the_finish_is_not_moved_to_today()
    {
        var overdue = Task(Day(1), Day(3));
        var dueToday = Task(Day(1), Day(5), ColumnCategory.InProgress);
        var doneLate = Task(Day(1), Day(2), ColumnCategory.Done);

        var forecast = Calculate([overdue, dueToday, doneLate]);

        Assert.Equal(new[] { overdue.Id }, forecast.OverdueTaskIds);
        Assert.Equal(Day(5), forecast.FinishDate);
    }

    [Fact]
    public void When_every_open_task_is_overdue_the_finish_stays_in_the_past()
    {
        var overdue = Task(Day(1), Day(3));

        var forecast = Calculate([overdue]);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(3), forecast.FinishDate);
        Assert.Equal(new[] { overdue.Id }, forecast.OverdueTaskIds);
    }

    [Fact]
    public void Today_changes_only_the_overdue_list()
    {
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(8), Day(12));
        ForecastTask[] tasks = [blocker, blocked];
        ForecastDependency[] dependencies = [new(blocker.Id, blocked.Id)];

        var early = ForecastCalculator.Calculate(tasks, dependencies, Day(1));
        var late = ForecastCalculator.Calculate(tasks, dependencies, Day(20));

        Assert.Equal(early.FinishDate, late.FinishDate);
        Assert.Equal(early.Delays, late.Delays);
        Assert.Empty(early.OverdueTaskIds);
        Assert.Equal(new[] { blocker.Id, blocked.Id }, late.OverdueTaskIds);
    }

    [Fact]
    public void The_same_tasks_and_dependencies_always_give_the_same_forecast_whatever_the_order_of_the_dependencies()
    {
        var first = Task(Day(1), Day(10));
        var second = Task(Day(5), Day(8));
        var third = Task(Day(2), Day(4));
        var other = Task(Day(1), Day(12));
        ForecastTask[] tasks = [first, second, third, other];

        var forecast = ForecastCalculator.Calculate(
            tasks,
            [new(first.Id, second.Id), new(second.Id, third.Id), new(other.Id, third.Id)],
            Today);
        var shuffled = ForecastCalculator.Calculate(
            tasks,
            [new(other.Id, third.Id), new(second.Id, third.Id), new(first.Id, second.Id), new(first.Id, second.Id)],
            Today);

        Assert.Equal(forecast.FinishDate, shuffled.FinishDate);
        Assert.Equal(forecast.FinishTaskId, shuffled.FinishTaskId);
        Assert.Equal(forecast.Delays, shuffled.Delays);
        Assert.Equal(forecast.OverdueTaskIds, shuffled.OverdueTaskIds);
    }

    [Fact]
    public void Dependencies_with_a_task_that_is_not_in_the_list_are_ignored()
    {
        var task = Task(Day(1), Day(3));

        var forecast = ForecastCalculator.Calculate([task], [new(Guid.NewGuid(), task.Id), new(task.Id, Guid.NewGuid())], Today);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Empty(forecast.Delays);
        Assert.Equal(Day(3), forecast.FinishDate);
    }

    [Fact]
    public void A_dependency_cycle_never_stops_the_calculation()
    {
        var first = Task(Day(1), Day(3));
        var second = Task(Day(2), Day(4));

        var forecast = Calculate([first, second], (first, second), (second, first));

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.NotNull(forecast.FinishDate);
    }

    private static DateTime Day(int day) => new(2026, 12, day, 0, 0, 0, DateTimeKind.Utc);

    private static ForecastTask Task(DateTime? start, DateTime? due, ColumnCategory status = ColumnCategory.ToDo) =>
        new(Guid.CreateVersion7(), status, start, due);

    private static ForecastResult Calculate(
        IReadOnlyList<ForecastTask> tasks, params (ForecastTask Blocking, ForecastTask Blocked)[] dependencies) =>
        ForecastCalculator.Calculate(
            tasks,
            dependencies.Select(d => new ForecastDependency(d.Blocking.Id, d.Blocked.Id)).ToList(),
            Today);
}
