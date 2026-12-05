using HotChocolate;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.AssignTask;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.UpdateTask;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Notifications;

[Collection(nameof(PostgresCollection))]
public class TaskDateNotificationTests(PostgresFixture database)
{
    private static readonly DateTime December1 = Day(1);
    private static readonly DateTime December5 = Day(5);
    private static readonly DateTime December6 = Day(6);
    private static readonly DateTime December7 = Day(7);
    private static readonly DateTime December8 = Day(8);

    [Fact]
    public async Task Setting_a_due_date_notifies_each_assignee_once_with_the_old_and_new_day()
    {
        var project = await GivenProjectAsync();
        var firstId = await GivenMemberAsync(project, ProjectRole.Writer);
        var secondId = await GivenMemberAsync(project, ProjectRole.Reader);
        var task = await CreateTaskAsync(project, "Login page", assigneeId: firstId);
        await AssignAsync(task.Id, secondId, project.MemberId);

        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December5)), project.MemberId);

        var saved = Assert.Single(await DateEventsAsync(project));
        Assert.Equal(task.Id, saved.TaskId);
        Assert.Equal(project.MemberId, saved.ActorId);
        Assert.Equal(new[] { new Change(TaskDateField.DueDate, null, December5) }, saved.Changes);
        Assert.Equal(new[] { firstId, secondId }.Order(), saved.Recipients);
    }

    [Fact]
    public async Task Changing_a_start_date_records_the_day_it_replaced()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, start: December1);

        await UpdateAsync(new UpdateTaskInput(task.Id, StartDate: At(December5)), project.MemberId);

        var saved = Assert.Single(await DateEventsAsync(project));
        Assert.Equal(new[] { new Change(TaskDateField.StartDate, December1, December5) }, saved.Changes);
        Assert.Equal(new[] { writerId }, saved.Recipients);
    }

    [Theory]
    [InlineData(TaskDateField.StartDate)]
    [InlineData(TaskDateField.DueDate)]
    public async Task Clearing_a_date_records_it_as_not_set(TaskDateField field)
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, start: December1, due: December5);
        var input = field == TaskDateField.StartDate
            ? new UpdateTaskInput(task.Id, StartDate: new Optional<DateTimeOffset?>(null))
            : new UpdateTaskInput(task.Id, DueDate: new Optional<DateTimeOffset?>(null));

        await UpdateAsync(input, project.MemberId);

        var saved = Assert.Single(await DateEventsAsync(project));
        var old = field == TaskDateField.StartDate ? December1 : December5;
        Assert.Equal(new[] { new Change(field, old, null) }, saved.Changes);
        Assert.Equal(new[] { writerId }, saved.Recipients);
    }

    [Fact]
    public async Task Changing_both_dates_in_one_edit_makes_one_event_with_both_changes()
    {
        var project = await GivenProjectAsync();
        var firstId = await GivenMemberAsync(project, ProjectRole.Writer);
        var secondId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", firstId, due: December5);
        await AssignAsync(task.Id, secondId, project.MemberId);

        await UpdateAsync(new UpdateTaskInput(task.Id, StartDate: At(December1), DueDate: At(December8)), project.MemberId);

        var saved = Assert.Single(await DateEventsAsync(project));
        Assert.Equal(
            new[] { new Change(TaskDateField.StartDate, null, December1), new Change(TaskDateField.DueDate, December5, December8) },
            saved.Changes);
        Assert.Equal(new[] { firstId, secondId }.Order(), saved.Recipients);
        await using var db = database.CreateDbContext();
        Assert.Equal(1, await db.notifications.CountAsync(n => n.RecipientId == firstId && n.Event.Type == NotificationType.TaskDatesChanged));
    }

    [Fact]
    public async Task Sending_both_dates_when_only_one_changes_records_only_that_one()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, start: December1, due: December5);

        await UpdateAsync(new UpdateTaskInput(task.Id, StartDate: At(December1), DueDate: At(December6)), project.MemberId);

        var saved = Assert.Single(await DateEventsAsync(project));
        Assert.Equal(new[] { new Change(TaskDateField.DueDate, December5, December6) }, saved.Changes);
    }

    [Fact]
    public async Task The_member_who_edits_the_dates_is_never_notified_even_as_an_assignee()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var shared = await CreateTaskAsync(project, "Login page", writerId);
        await AssignAsync(shared.Id, project.MemberId, project.MemberId);
        var own = await CreateTaskAsync(project, "Signup page", project.MemberId);

        await UpdateAsync(new UpdateTaskInput(shared.Id, DueDate: At(December5)), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(own.Id, DueDate: At(December5)), project.MemberId);

        var saved = Assert.Single(await DateEventsAsync(project));
        Assert.Equal(shared.Id, saved.TaskId);
        Assert.Equal(new[] { writerId }, saved.Recipients);
    }

    [Fact]
    public async Task A_task_without_assignees_notifies_nobody()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        await UpdateAsync(new UpdateTaskInput(task.Id, StartDate: At(December1), DueDate: At(December5)), project.MemberId);

        Assert.Empty(await DateEventsAsync(project));
        Assert.Equal(December5, (await SavedDatesAsync(task.Id)).DueDate);
    }

    [Fact]
    public async Task Only_the_assignees_of_the_edited_task_are_notified_not_those_of_its_subtasks_or_the_tasks_it_blocks()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var parent = await CreateTaskAsync(project, "Login page");
        await CreateTaskAsync(project, "Login tests", writerId, parentId: parent.Id);
        var blocked = await CreateTaskAsync(project, "Signup page", writerId);
        await using (var db = database.CreateDbContext())
        {
            db.taskDependencies.Add(new TaskDependency(parent.Id, blocked.Id));
            await db.SaveChangesAsync();
        }

        await UpdateAsync(new UpdateTaskInput(parent.Id, StartDate: At(December1), DueDate: At(December5)), project.MemberId);

        Assert.Empty(await DateEventsAsync(project));
        Assert.Null((await SavedDatesAsync(blocked.Id)).DueDate);
    }

    [Fact]
    public async Task An_assignee_who_left_the_project_is_not_notified()
    {
        var project = await GivenProjectAsync();
        var leavingId = await GivenMemberAsync(project, ProjectRole.Writer);
        var stayingId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", leavingId);
        await AssignAsync(task.Id, stayingId, project.MemberId);
        await RemoveMemberAsync(project, leavingId);

        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December5)), project.MemberId);

        Assert.Equal(new[] { stayingId }, Assert.Single(await DateEventsAsync(project)).Recipients);
    }

    [Theory]
    [InlineData("2026-12-05T15:30:00Z", "2026-12-01T23:59:59Z")]
    [InlineData("2026-12-05T00:00:00+07:00", "2026-12-01T00:00:00-08:00")]
    [InlineData("2026-12-05T21:30:00-08:00", "2026-12-01T06:00:00+03:00")]
    public async Task Another_time_or_offset_on_the_same_saved_day_notifies_nobody(string due, string start)
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, start: December1, due: December5);

        await UpdateAsync(
            new UpdateTaskInput(task.Id, StartDate: DateTimeOffset.Parse(start), DueDate: DateTimeOffset.Parse(due)),
            project.MemberId);

        Assert.Empty(await DateEventsAsync(project));
        Assert.Equal(Dates(December1, December5), await SavedDatesAsync(task.Id));
    }

    [Fact]
    public async Task Sending_the_same_edit_again_notifies_once()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);
        var edit = new UpdateTaskInput(task.Id, StartDate: At(December1), DueDate: At(December5));

        await UpdateAsync(edit, project.MemberId);
        await UpdateAsync(edit, project.MemberId);

        Assert.Single(await DateEventsAsync(project));
    }

    [Fact]
    public async Task Each_later_real_edit_is_a_separate_event_from_the_day_before_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);

        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December5)), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December6)), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December5)), project.MemberId);

        var saved = await DateEventsAsync(project);
        Assert.Equal(
            new[]
            {
                new Change(TaskDateField.DueDate, null, December5),
                new Change(TaskDateField.DueDate, December5, December6),
                new Change(TaskDateField.DueDate, December6, December5)
            },
            saved.Select(s => Assert.Single(s.Changes)));
        Assert.Equal(3, saved.Select(s => s.EventId).Distinct().Count());
    }

    [Fact]
    public async Task Editing_other_fields_notifies_nobody()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, start: December1, due: December5);

        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login and signup page"), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(task.Id, Priority: TaskPriority.High, StoryPoints: 5), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(task.Id, Description: "Use the new logo"), project.MemberId);

        Assert.Empty(await DateEventsAsync(project));
    }

    [Fact]
    public async Task Creating_a_task_with_dates_notifies_only_the_assignment()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);

        await CreateTaskAsync(project, "Login page", writerId, start: December1, due: December5);

        Assert.Empty(await DateEventsAsync(project));
        await using var db = database.CreateDbContext();
        Assert.Equal(
            NotificationType.TaskAssigned,
            await db.notificationEvents.Where(e => e.ProjectId == project.ProjectId).Select(e => e.Type).SingleAsync());
    }

    [Fact]
    public async Task A_refused_date_notifies_nobody_and_saves_nothing()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, start: December5, due: December8);

        await Assert.ThrowsAsync<DomainException>(() =>
            UpdateAsync(new UpdateTaskInput(task.Id, Title: "Not saved", DueDate: At(December1)), project.MemberId));

        Assert.Empty(await DateEventsAsync(project));
        Assert.Equal(Dates(December5, December8), await SavedDatesAsync(task.Id));
    }

    [Fact]
    public async Task A_reader_or_someone_outside_the_project_cannot_change_dates_and_nobody_is_notified()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var readerId = await GivenMemberAsync(project, ProjectRole.Reader);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);
        var task = await CreateTaskAsync(project, "Login page", writerId);
        var edit = new UpdateTaskInput(task.Id, DueDate: At(December5));

        await Assert.ThrowsAsync<ForbiddenException>(() => UpdateAsync(edit, readerId));
        await Assert.ThrowsAsync<NotFoundException>(() => UpdateAsync(edit, outsiderId));

        Assert.Empty(await DateEventsAsync(project));
        Assert.Null((await SavedDatesAsync(task.Id)).DueDate);
    }

    [Fact]
    public async Task When_saving_the_notification_fails_the_dates_are_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, due: December5);

        await WithFailingInsertAsync("notifications", $"NEW.\"RecipientId\" = '{writerId}'", () =>
            Assert.ThrowsAsync<DbUpdateException>(() =>
                UpdateAsync(new UpdateTaskInput(task.Id, Title: "Not saved", DueDate: At(December6)), project.MemberId)));

        Assert.Empty(await DateEventsAsync(project));
        Assert.Equal(Dates(null, December5), await SavedDatesAsync(task.Id));
        await using var db = database.CreateDbContext();
        Assert.Equal("Login page", await db.Set<TaskItem>().Where(t => t.Id == task.Id).Select(t => t.Title).SingleAsync());
    }

    [Fact]
    public async Task When_saving_the_date_change_fails_the_dates_are_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var rareDay = new DateTime(2031, 1, 17, 0, 0, 0, DateTimeKind.Utc);
        var task = await CreateTaskAsync(project, "Login page", writerId, due: December5);

        await WithFailingInsertAsync("notification_date_changes", $"NEW.\"NewDate\" = '{rareDay:yyyy-MM-dd}T00:00:00Z'", () =>
            Assert.ThrowsAsync<DbUpdateException>(() =>
                UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(rareDay)), project.MemberId)));

        Assert.Empty(await DateEventsAsync(project));
        Assert.Equal(Dates(null, December5), await SavedDatesAsync(task.Id));
    }

    [Fact]
    public async Task The_same_edit_sent_three_times_at_once_notifies_once()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);
        var edit = new UpdateTaskInput(task.Id, StartDate: At(December1), DueDate: At(December5));

        await Task.WhenAll(
            UpdateAsync(edit, project.MemberId),
            UpdateAsync(edit, project.MemberId),
            UpdateAsync(edit, project.MemberId));

        var saved = Assert.Single(await DateEventsAsync(project));
        Assert.Equal(new[] { writerId }, saved.Recipients);
        Assert.Equal(Dates(December1, December5), await SavedDatesAsync(task.Id));
    }

    [Fact]
    public async Task Two_different_edits_at_once_each_record_the_day_they_really_replaced()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId, due: December5);

        await Task.WhenAll(
            UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December6)), project.MemberId),
            UpdateAsync(new UpdateTaskInput(task.Id, DueDate: At(December7)), project.MemberId));

        var changes = (await DateEventsAsync(project)).Select(s => Assert.Single(s.Changes)).ToList();
        Assert.Equal(2, changes.Count);
        Assert.Equal(December5, changes[0].OldDate);
        Assert.Equal(changes[0].NewDate, changes[1].OldDate);
        Assert.Equal(changes[1].NewDate, (await SavedDatesAsync(task.Id)).DueDate);
        Assert.Equal(new[] { December6, December7 }, changes.Select(c => c.NewDate!.Value).Order());
    }

    private sealed record Change(TaskDateField Field, DateTime? OldDate, DateTime? NewDate);

    private sealed record DateEvent(Guid EventId, Guid TaskId, Guid? ActorId, List<Change> Changes, List<Guid> Recipients);

    private static DateTime Day(int day) => new(2026, 12, day, 0, 0, 0, DateTimeKind.Utc);

    private static DateTimeOffset At(DateTime day) => new(day, TimeSpan.Zero);

    private static (DateTime? StartDate, DateTime? DueDate) Dates(DateTime? startDate, DateTime? dueDate) => (startDate, dueDate);

    private async Task<List<DateEvent>> DateEventsAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var events = await db.notificationEvents
            .Where(e => e.ProjectId == project.ProjectId && e.Type == NotificationType.TaskDatesChanged)
            .OrderBy(e => e.CreatedAt).ThenBy(e => e.Id)
            .Select(e => new
            {
                e.Id,
                e.TaskId,
                e.ActorId,
                Changes = e.DateChanges.Select(c => new { c.Field, c.OldDate, c.NewDate }).ToList(),
                Recipients = e.Notifications.Select(n => n.RecipientId).ToList()
            })
            .ToListAsync();

        return events
            .Select(e => new DateEvent(
                e.Id,
                e.TaskId,
                e.ActorId,
                e.Changes.OrderBy(c => c.Field).Select(c => new Change(c.Field, c.OldDate, c.NewDate)).ToList(),
                e.Recipients.Order().ToList()))
            .ToList();
    }

    private async Task<(DateTime? StartDate, DateTime? DueDate)> SavedDatesAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>()
            .Where(t => t.Id == taskId)
            .Select(t => new { t.StartDate, t.DueDate })
            .SingleAsync();
        return (saved.StartDate, saved.DueDate);
    }

    private async Task WithFailingInsertAsync(string table, string condition, Func<Task> act)
    {
        var trigger = $"fail_{table}_{Guid.NewGuid():N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_date_notification_insert() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while saving the notification.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE INSERT ON {table}
            FOR EACH ROW WHEN ({condition})
            EXECUTE FUNCTION fail_date_notification_insert();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON {table};";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await act();
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task<Guid> GivenMemberAsync(TestProject project, ProjectRole role)
    {
        await using var db = database.CreateDbContext();
        return await TestData.AddMemberAsync(db, project.ProjectId, role);
    }

    private async Task<TaskDto> CreateTaskAsync(
        TestProject project,
        string title,
        Guid? assigneeId = null,
        DateTime? start = null,
        DateTime? due = null,
        Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(
                new CreateTaskInput(
                    project.BoardId,
                    null,
                    title,
                    null,
                    assigneeId,
                    null,
                    due is DateTime d ? At(d) : null,
                    parentId,
                    start is DateTime s ? At(s) : null),
                project.MemberId,
                CancellationToken.None);
    }

    private async Task AssignAsync(Guid taskId, Guid assigneeId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        var membership = new ProjectMembershipService(database);
        await new AssignTaskHandler(db, new TaskLookupService(db, membership), membership, new TaskNotifier(db))
            .HandleAsync(new AssignTaskInput(taskId, assigneeId), userId, CancellationToken.None);
    }

    private async Task UpdateAsync(UpdateTaskInput input, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new UpdateTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskNotifier(db))
            .HandleAsync(input, userId, CancellationToken.None);
    }

    private async Task RemoveMemberAsync(TestProject project, Guid memberId)
    {
        await using var db = database.CreateDbContext();
        await new RemoveProjectMemberHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new RemoveProjectMemberInput(project.ProjectId, memberId), project.MemberId, CancellationToken.None);
    }
}
