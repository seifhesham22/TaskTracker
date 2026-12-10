using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Forecasting;

namespace TaskTracker.API.Tests.Domain;

public class ForecastCalculatorTests
{
    private static readonly DateTime Today = Day(5);

    [Fact]
    public void A_project_without_tasks_has_no_remaining_work_and_no_estimate()
    {
        var forecast = Calculate([]);

        Assert.Equal(ForecastStatus.NoRemainingWork, forecast.Status);
        Assert.Null(forecast.PlannedFinishDate);
        Assert.Null(forecast.FinishTaskId);
        Assert.Equal(0, forecast.RemainingTaskCount);
        Assert.Null(forecast.IncompleteReason);
        Assert.Empty(forecast.Warnings);
        Assert.Empty(forecast.MissingDueDateTaskIds);
        Assert.Empty(forecast.OverdueTaskIds);
        Assert.Empty(forecast.DependencyConflicts);
    }

    [Fact]
    public void Done_and_cancelled_tasks_are_no_remaining_work_even_without_dates_or_with_past_dates()
    {
        var forecast = Calculate([
            Task(null, null, ColumnCategory.Done),
            Task(null, Day(1), ColumnCategory.Cancelled)]);

        Assert.Equal(ForecastStatus.NoRemainingWork, forecast.Status);
        Assert.Null(forecast.PlannedFinishDate);
        Assert.Equal(0, forecast.RemainingTaskCount);
        Assert.Empty(forecast.Warnings);
        Assert.Empty(forecast.OverdueTaskIds);
    }

    [Fact]
    public void The_estimate_is_the_latest_saved_due_date_of_the_remaining_tasks()
    {
        var first = Task(Day(1), Day(10), ColumnCategory.Backlog);
        var second = Task(Day(3), Day(15), ColumnCategory.InProgress);

        var forecast = Calculate([first, second]);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(15), forecast.PlannedFinishDate);
        Assert.Equal(second.Id, forecast.FinishTaskId);
        Assert.Equal(2, forecast.RemainingTaskCount);
        Assert.Null(forecast.IncompleteReason);
        Assert.Empty(forecast.Warnings);
    }

    [Fact]
    public void A_due_date_alone_is_enough()
    {
        var first = Task(null, Day(10));
        var second = Task(null, Day(15), ColumnCategory.Backlog);

        var forecast = Calculate([first, second]);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(15), forecast.PlannedFinishDate);
        Assert.Empty(forecast.MissingDueDateTaskIds);
    }

    [Fact]
    public void Done_and_cancelled_tasks_with_later_dates_do_not_extend_the_estimate()
    {
        var remaining = Task(null, Day(10));

        var forecast = Calculate([
            remaining,
            Task(Day(1), Day(30), ColumnCategory.Done),
            Task(null, Day(31), ColumnCategory.Cancelled)]);

        Assert.Equal(Day(10), forecast.PlannedFinishDate);
        Assert.Equal(remaining.Id, forecast.FinishTaskId);
        Assert.Equal(1, forecast.RemainingTaskCount);
    }

    [Fact]
    public void Tasks_due_on_the_same_last_day_name_the_first_one_in_the_given_order()
    {
        var first = Task(Day(1), Day(10));
        var second = Task(null, Day(10));

        Assert.Equal(first.Id, Calculate([first, second]).FinishTaskId);
        Assert.Equal(second.Id, Calculate([second, first]).FinishTaskId);
    }

    [Fact]
    public void A_remaining_task_without_a_due_date_makes_the_forecast_incomplete_and_is_named()
    {
        var dated = Task(null, Day(15));
        var startOnly = Task(Day(2), null, ColumnCategory.InProgress);
        var undated = Task(null, null, ColumnCategory.Backlog);

        var forecast = Calculate([startOnly, dated, undated]);

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Null(forecast.PlannedFinishDate);
        Assert.Null(forecast.FinishTaskId);
        Assert.Equal(3, forecast.RemainingTaskCount);
        Assert.Equal(ForecastIncompleteReason.MissingDueDate, forecast.IncompleteReason);
        Assert.Equal(new[] { startOnly.Id, undated.Id }, forecast.MissingDueDateTaskIds);
    }

    [Fact]
    public void A_parent_without_a_due_date_is_missing_even_when_its_subtasks_have_one()
    {
        var parent = Task(Day(1), null);
        var subtask = Task(Day(1), Day(8));

        var forecast = Calculate([parent, subtask]);

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Null(forecast.PlannedFinishDate);
        Assert.Equal(parent.Id, Assert.Single(forecast.MissingDueDateTaskIds));
    }

    [Fact]
    public void An_incomplete_forecast_still_reports_overdue_tasks_and_dependency_conflicts()
    {
        var overdue = Task(Day(1), Day(4));
        var blocked = Task(Day(3), Day(9));
        var undated = Task(null, null);

        var forecast = Calculate([overdue, blocked, undated], (overdue, blocked));

        Assert.Equal(ForecastStatus.Incomplete, forecast.Status);
        Assert.Equal(new[] { ForecastWarning.OverdueTasks, ForecastWarning.DependencyConflicts }, forecast.Warnings);
        Assert.Equal(overdue.Id, Assert.Single(forecast.OverdueTaskIds));
        Assert.Equal(blocked.Id, Assert.Single(forecast.DependencyConflicts).BlockedTaskId);
    }

    [Fact]
    public void An_overdue_task_is_flagged_and_neither_its_date_nor_the_estimate_moves_to_today()
    {
        var overdue = Task(null, Day(10));
        var later = Task(null, Day(15));

        var forecast = Calculate([overdue, later], today: Day(12));

        Assert.Equal(overdue.Id, Assert.Single(forecast.OverdueTaskIds));
        Assert.Equal(new[] { ForecastWarning.OverdueTasks }, forecast.Warnings);
        Assert.Equal(Day(15), forecast.PlannedFinishDate);
    }

    [Theory]
    [InlineData(11, false)]
    [InlineData(12, false)]
    [InlineData(13, true)]
    public void A_task_is_overdue_only_from_the_day_after_its_due_day(int today, bool overdue)
    {
        var task = Task(null, Day(12));

        var forecast = Calculate([task], today: Day(today));

        Assert.Equal(overdue, forecast.OverdueTaskIds.Contains(task.Id));
        Assert.Equal(overdue, forecast.Warnings.Contains(ForecastWarning.PlannedFinishInPast));
    }

    [Fact]
    public void A_planned_finish_in_the_past_stays_that_day_and_is_flagged()
    {
        var first = Task(Day(1), Day(2));
        var last = Task(null, Day(3));

        var forecast = Calculate([first, last], today: Day(12));

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Equal(Day(3), forecast.PlannedFinishDate);
        Assert.Equal(new[] { ForecastWarning.PlannedFinishInPast, ForecastWarning.OverdueTasks }, forecast.Warnings);
        Assert.Equal(new[] { first.Id, last.Id }, forecast.OverdueTaskIds);
    }

    [Fact]
    public void Today_changes_only_the_overdue_flags()
    {
        var first = Task(Day(1), Day(4));
        var second = Task(Day(3), Day(9));
        var dependencies = new[] { (first, second) };

        var early = Calculate([first, second], Day(1), dependencies);
        var late = Calculate([first, second], Day(8), dependencies);

        Assert.Equal(early.PlannedFinishDate, late.PlannedFinishDate);
        Assert.Equal(early.DependencyConflicts, late.DependencyConflicts);
        Assert.Empty(early.OverdueTaskIds);
        Assert.Equal(first.Id, Assert.Single(late.OverdueTaskIds));
    }

    [Fact]
    public void An_overlapping_dependency_is_a_warning_and_never_moves_the_estimate()
    {
        var blocking = Task(Day(1), Day(12));
        var blocked = Task(Day(10), Day(16));

        var withLink = Calculate([blocking, blocked], (blocking, blocked));
        var withoutLink = Calculate([blocking, blocked]);

        Assert.Equal(Day(16), withLink.PlannedFinishDate);
        Assert.Equal(withoutLink.PlannedFinishDate, withLink.PlannedFinishDate);
        Assert.Equal(new[] { ForecastWarning.DependencyConflicts }, withLink.Warnings);
        Assert.Equal(new DependencyConflict(blocking.Id, blocked.Id, 3), Assert.Single(withLink.DependencyConflicts));
        Assert.Empty(withoutLink.Warnings);
    }

    [Theory]
    [InlineData(9, 2)]
    [InlineData(10, 1)]
    [InlineData(11, 0)]
    public void A_blocked_task_starting_on_or_before_its_blockers_due_day_conflicts(int blockedStart, int overlapDays)
    {
        var blocking = Task(Day(1), Day(10));
        var blocked = Task(Day(blockedStart), Day(20));

        var conflicts = Calculate([blocking, blocked], (blocking, blocked)).DependencyConflicts;

        if (overlapDays == 0)
            Assert.Empty(conflicts);
        else
            Assert.Equal(overlapDays, Assert.Single(conflicts).OverlapDays);
    }

    [Theory]
    [InlineData(1, 20, 10, 12, 3)]
    [InlineData(1, 20, 10, 10, 1)]
    [InlineData(1, 12, 10, 16, 3)]
    [InlineData(1, 10, 10, 20, 1)]
    [InlineData(null, 12, 10, 16, 3)]
    [InlineData(1, 12, 10, null, 3)]
    [InlineData(11, 12, 10, 10, 1)]
    public void Overlap_days_run_from_the_blocked_start_to_the_earlier_due_day(
        int? blockingStart, int blockingDue, int blockedStart, int? blockedDue, int overlapDays)
    {
        var blocking = Task(blockingStart is int start ? Day(start) : null, Day(blockingDue));
        var blocked = Task(Day(blockedStart), blockedDue is int due ? Day(due) : null);

        var conflict = Assert.Single(Calculate([blocking, blocked], (blocking, blocked)).DependencyConflicts);

        Assert.Equal(overlapDays, conflict.OverlapDays);
    }

    [Fact]
    public void A_dependency_is_only_checked_when_both_relevant_dates_are_known()
    {
        var blockerWithoutDue = Task(Day(1), null);
        var blockedWithoutStart = Task(null, Day(3));
        var blocker = Task(Day(1), Day(10));
        var blocked = Task(Day(2), Day(12));

        var forecast = Calculate(
            [blockerWithoutDue, blockedWithoutStart, blocker, blocked],
            (blockerWithoutDue, blocked),
            (blocker, blockedWithoutStart));

        Assert.Empty(forecast.DependencyConflicts);
        Assert.DoesNotContain(ForecastWarning.DependencyConflicts, forecast.Warnings);
    }

    [Theory]
    [InlineData(ColumnCategory.Done, ColumnCategory.ToDo)]
    [InlineData(ColumnCategory.Cancelled, ColumnCategory.ToDo)]
    [InlineData(ColumnCategory.ToDo, ColumnCategory.Done)]
    [InlineData(ColumnCategory.ToDo, ColumnCategory.Cancelled)]
    public void A_dependency_with_a_finished_or_cancelled_task_is_no_conflict(ColumnCategory blockingStatus, ColumnCategory blockedStatus)
    {
        var blocking = Task(Day(1), Day(10), blockingStatus);
        var blocked = Task(Day(2), Day(12), blockedStatus);

        Assert.Empty(Calculate([blocking, blocked], (blocking, blocked)).DependencyConflicts);
    }

    [Fact]
    public void Conflicts_are_listed_once_in_the_order_of_the_blocked_then_the_blocking_task()
    {
        var first = Task(Day(1), Day(10));
        var second = Task(Day(2), Day(11));
        var third = Task(Day(3), Day(12));

        var forecast = Calculate([first, second, third], (second, third), (first, third), (first, second), (first, second));

        Assert.Equal(
            new[] { (first.Id, second.Id), (first.Id, third.Id), (second.Id, third.Id) },
            forecast.DependencyConflicts.Select(c => (c.BlockingTaskId, c.BlockedTaskId)));
    }

    [Fact]
    public void Self_links_and_links_to_unknown_tasks_are_ignored()
    {
        var task = Task(Day(1), Day(3));

        var forecast = ForecastCalculator.Calculate(
            [task],
            [new(task.Id, task.Id), new(Guid.NewGuid(), task.Id), new(task.Id, Guid.NewGuid())],
            Today);

        Assert.Equal(ForecastStatus.Calculated, forecast.Status);
        Assert.Empty(forecast.DependencyConflicts);
    }

    [Fact]
    public void A_dependency_cycle_is_reported_without_stopping_the_calculation()
    {
        var first = Task(Day(1), Day(3));
        var second = Task(Day(2), Day(4));

        var forecast = Calculate([first, second], (first, second), (second, first));

        Assert.Equal(Day(4), forecast.PlannedFinishDate);
        Assert.Equal(2, forecast.DependencyConflicts.Count);
    }

    [Fact]
    public void Each_task_is_evaluated_once()
    {
        var task = Task(null, Day(1));

        var forecast = Calculate([task, task]);

        Assert.Equal(1, forecast.RemainingTaskCount);
        Assert.Equal(task.Id, Assert.Single(forecast.OverdueTaskIds));
    }

    private static DateTime Day(int day) => new(2026, 12, day, 0, 0, 0, DateTimeKind.Utc);

    private static ForecastTask Task(DateTime? start, DateTime? due, ColumnCategory status = ColumnCategory.ToDo) =>
        new(Guid.CreateVersion7(), status, start, due);

    private static ForecastResult Calculate(
        IReadOnlyList<ForecastTask> tasks, params (ForecastTask Blocking, ForecastTask Blocked)[] dependencies) =>
        Calculate(tasks, Today, dependencies);

    private static ForecastResult Calculate(
        IReadOnlyList<ForecastTask> tasks, DateTime today, params (ForecastTask Blocking, ForecastTask Blocked)[] dependencies) =>
        ForecastCalculator.Calculate(
            tasks,
            dependencies.Select(d => new ForecastDependency(d.Blocking.Id, d.Blocked.Id)).ToList(),
            today);
}
