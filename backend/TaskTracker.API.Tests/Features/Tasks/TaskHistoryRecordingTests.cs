using HotChocolate;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.AddTaskComment;
using TaskTracker.API.Features.Tasks.AssignTask;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.MoveTask;
using TaskTracker.API.Features.Tasks.RankTask;
using TaskTracker.API.Features.Tasks.UnassignTask;
using TaskTracker.API.Features.Tasks.UpdateTask;
using TaskTracker.API.Shared.Completion;
using TaskTracker.API.Shared.Dependencies;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Tasks;

[Collection(nameof(PostgresCollection))]
public class TaskHistoryRecordingTests(PostgresFixture database)
{
    private static readonly DateTimeOffset December1 = new(2026, 12, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset December5 = new(2026, 12, 5, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task An_edit_is_recorded_with_who_made_it_and_when()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        var before = DateTime.UtcNow;

        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login and signup page"), writerId);

        var entry = Assert.Single(await HistoryAsync(task.Id));
        Assert.Equal(writerId, entry.ActorId);
        Assert.InRange(entry.CreatedAt, before, DateTime.UtcNow);
        Assert.Equal(new[] { new Change(TaskHistoryField.Title, "Login page", "Login and signup page") }, entry.Changes);
    }

    [Fact]
    public async Task Editing_several_fields_at_once_records_one_entry_with_every_change()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        await UpdateAsync(
            new UpdateTaskInput(
                task.Id,
                Title: "Login and signup page",
                Description: "Both forms",
                Priority: TaskPriority.Critical,
                StartDate: December1,
                DueDate: December5,
                StoryPoints: 8),
            project.MemberId);

        Assert.Equal(
            new[]
            {
                new Change(TaskHistoryField.Title, "Login page", "Login and signup page"),
                new Change(TaskHistoryField.Description, null, "Both forms"),
                new Change(TaskHistoryField.Priority, null, "CRITICAL"),
                new Change(TaskHistoryField.StartDate, null, "2026-12-01"),
                new Change(TaskHistoryField.DueDate, null, "2026-12-05"),
                new Change(TaskHistoryField.StoryPoints, null, "8")
            },
            Assert.Single(await HistoryAsync(task.Id)).Changes);
    }

    [Fact]
    public async Task Each_later_edit_is_a_new_entry_starting_from_the_value_before_it()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: December5), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: December1), project.MemberId);
        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: new Optional<DateTimeOffset?>(null)), project.MemberId);

        Assert.Equal(
            new[]
            {
                new Change(TaskHistoryField.DueDate, null, "2026-12-05"),
                new Change(TaskHistoryField.DueDate, "2026-12-05", "2026-12-01"),
                new Change(TaskHistoryField.DueDate, "2026-12-01", null)
            },
            (await HistoryAsync(task.Id)).Select(e => Assert.Single(e.Changes)));
    }

    [Fact]
    public async Task An_edit_that_changes_nothing_records_nothing()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page", start: December1, due: December5);

        await UpdateAsync(new UpdateTaskInput(task.Id), project.MemberId);
        await UpdateAsync(
            new UpdateTaskInput(
                task.Id,
                Title: "  Login page ",
                Description: "   ",
                Priority: new Optional<TaskPriority?>(null),
                StartDate: December1.AddHours(9),
                DueDate: December5.AddHours(23),
                StoryPoints: new Optional<int?>(null)),
            project.MemberId);

        Assert.Empty(await HistoryAsync(task.Id));
    }

    [Fact]
    public async Task Creating_a_task_records_nothing()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);

        var task = await CreateTaskAsync(project, "Login page", writerId, December1, December5);

        Assert.Empty(await HistoryAsync(task.Id));
    }

    [Fact]
    public async Task Moving_a_task_records_the_status_it_left_and_the_status_it_entered()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await MoveAsync(task.Id, project.InProgressColumnId, writerId);
        await MoveAsync(task.Id, project.DoneColumnId, project.MemberId);

        var history = await HistoryAsync(task.Id);
        Assert.Equal(new Guid?[] { writerId, project.MemberId }, history.Select(e => e.ActorId));
        Assert.Equal(
            new[]
            {
                new Change(TaskHistoryField.Status, "BACKLOG", "IN_PROGRESS"),
                new Change(TaskHistoryField.Status, "IN_PROGRESS", "DONE")
            },
            history.Select(e => Assert.Single(e.Changes)));
    }

    [Fact]
    public async Task Moving_to_the_same_column_or_to_another_column_with_the_same_status_records_nothing()
    {
        var project = await GivenProjectAsync();
        var review = await AddColumnAsync(project, ColumnCategory.InProgress);
        var task = await CreateTaskAsync(project, "Login page", columnId: project.InProgressColumnId);

        await MoveAsync(task.Id, project.InProgressColumnId, project.MemberId);
        await MoveAsync(task.Id, review, project.MemberId);

        Assert.Equal(review, await ColumnOfAsync(task.Id));
        Assert.Empty(await HistoryAsync(task.Id));
    }

    [Fact]
    public async Task Each_assignee_added_or_removed_is_recorded_separately()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var firstId = await GivenMemberAsync(project, ProjectRole.Writer);
        var secondId = await GivenMemberAsync(project, ProjectRole.Reader);
        var task = await CreateTaskAsync(project, "Login page");

        await AssignAsync(task.Id, firstId, writerId);
        await AssignAsync(task.Id, secondId, writerId);
        await UnassignAsync(task.Id, firstId, project.MemberId);

        var history = await HistoryAsync(task.Id);
        Assert.Equal(new Guid?[] { writerId, writerId, project.MemberId }, history.Select(e => e.ActorId));
        Assert.Equal(
            new[]
            {
                new Change(TaskHistoryField.AssigneeAdded, null, null, firstId),
                new Change(TaskHistoryField.AssigneeAdded, null, null, secondId),
                new Change(TaskHistoryField.AssigneeRemoved, null, null, firstId)
            },
            history.Select(e => Assert.Single(e.Changes)));
    }

    [Fact]
    public async Task Assigning_someone_already_assigned_or_unassigning_someone_not_assigned_records_nothing()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var otherId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);

        await AssignAsync(task.Id, writerId, project.MemberId);
        await UnassignAsync(task.Id, otherId, project.MemberId);

        Assert.Empty(await HistoryAsync(task.Id));
    }

    [Fact]
    public async Task An_edit_refused_by_a_rule_records_nothing_and_saves_nothing()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page", start: December5);

        await Assert.ThrowsAsync<DomainException>(() =>
            UpdateAsync(new UpdateTaskInput(task.Id, Title: "Not saved", DueDate: December1), project.MemberId));
        await Assert.ThrowsAsync<DomainException>(() =>
            UpdateAsync(new UpdateTaskInput(task.Id, Title: "   "), project.MemberId));
        await Assert.ThrowsAsync<DomainException>(() =>
            UpdateAsync(new UpdateTaskInput(task.Id, Priority: TaskPriority.High, StoryPoints: 101), project.MemberId));

        Assert.Empty(await HistoryAsync(task.Id));
        Assert.Equal("Login page", (await SavedAsync(task.Id)).Title);
    }

    [Fact]
    public async Task A_reader_or_someone_outside_the_project_changes_nothing_and_nothing_is_recorded()
    {
        var project = await GivenProjectAsync();
        var readerId = await GivenMemberAsync(project, ProjectRole.Reader);
        var assigneeId = await GivenMemberAsync(project, ProjectRole.Writer);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);
        var task = await CreateTaskAsync(project, "Login page", assigneeId);

        foreach (var (userId, error) in new[] { (readerId, typeof(ForbiddenException)), (outsiderId, typeof(NotFoundException)) })
        {
            await Assert.ThrowsAsync(error, () => UpdateAsync(new UpdateTaskInput(task.Id, Title: "Not saved"), userId));
            await Assert.ThrowsAsync(error, () => MoveAsync(task.Id, project.DoneColumnId, userId));
            await Assert.ThrowsAsync(error, () => AssignAsync(task.Id, readerId, userId));
            await Assert.ThrowsAsync(error, () => UnassignAsync(task.Id, assigneeId, userId));
        }

        Assert.Empty(await HistoryAsync(task.Id));
    }

    [Fact]
    public async Task A_refused_move_or_assignment_records_nothing()
    {
        var project = await GivenProjectAsync();
        var blocking = await CreateTaskAsync(project, "Design the API");
        var blocked = await CreateTaskAsync(project, "Build the API");
        var parent = await CreateTaskAsync(project, "Release the API");
        await CreateTaskAsync(project, "Write the tests", parentId: parent.Id);
        await BlockAsync(blocking.Id, blocked.Id);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        await Assert.ThrowsAsync<BlockedTaskException>(() => MoveAsync(blocked.Id, project.InProgressColumnId, project.MemberId));
        await Assert.ThrowsAsync<IncompleteSubtasksException>(() => MoveAsync(parent.Id, project.DoneColumnId, project.MemberId));
        await Assert.ThrowsAsync<BadUserInputException>(() => AssignAsync(blocked.Id, outsiderId, project.MemberId));

        Assert.Equal(project.BacklogColumnId, await ColumnOfAsync(blocked.Id));
        Assert.Equal(project.BacklogColumnId, await ColumnOfAsync(parent.Id));
        Assert.Empty(await HistoryAsync(blocked.Id));
        Assert.Empty(await HistoryAsync(parent.Id));
    }

    [Fact]
    public async Task Comments_and_ranking_record_nothing()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var other = await CreateTaskAsync(project, "Signup page");

        await CommentAsync(task.Id, project.MemberId, "Looks good");
        await RankAsync(task.Id, other.Id, project.MemberId);

        Assert.Empty(await HistoryAsync(task.Id));
    }

    [Fact]
    public async Task When_saving_a_change_fails_the_edit_and_its_notification_are_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);

        await WithFailingInsertAsync("task_field_changes", "NEW.\"NewValue\" = '2026-12-05'", () =>
            Assert.ThrowsAsync<DbUpdateException>(() =>
                UpdateAsync(new UpdateTaskInput(task.Id, Title: "Not saved", DueDate: December5), project.MemberId)));

        var saved = await SavedAsync(task.Id);
        Assert.Equal("Login page", saved.Title);
        Assert.Null(saved.DueDate);
        Assert.Empty(await HistoryAsync(task.Id));
        Assert.Empty(await NotificationTypesAsync(project, task.Id, NotificationType.TaskDatesChanged));
    }

    [Fact]
    public async Task When_saving_the_entry_fails_the_move_and_its_notification_are_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Design the API");
        var blocked = await CreateTaskAsync(project, "Build the API", writerId);
        await BlockAsync(task.Id, blocked.Id);

        await WithFailingInsertAsync("task_history", $"NEW.\"TaskId\" = '{task.Id}'", () =>
            Assert.ThrowsAsync<DbUpdateException>(() => MoveAsync(task.Id, project.DoneColumnId, project.MemberId)));

        Assert.Equal(project.BacklogColumnId, await ColumnOfAsync(task.Id));
        Assert.Empty(await HistoryAsync(task.Id));
        Assert.Empty(await NotificationTypesAsync(project, task.Id, NotificationType.BlockingTaskDone));
    }

    [Fact]
    public async Task When_saving_the_entry_fails_the_assignment_and_its_notification_are_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await WithFailingInsertAsync("task_history", $"NEW.\"TaskId\" = '{task.Id}'", () =>
            Assert.ThrowsAsync<DbUpdateException>(() => AssignAsync(task.Id, writerId, project.MemberId)));

        Assert.Empty(await AssigneesAsync(task.Id));
        Assert.Empty(await HistoryAsync(task.Id));
        Assert.Empty(await NotificationTypesAsync(project, task.Id, NotificationType.TaskAssigned));
    }

    [Fact]
    public async Task Two_renames_at_once_each_record_the_title_they_really_replaced()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        await Task.WhenAll(
            UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login form"), project.MemberId),
            UpdateAsync(new UpdateTaskInput(task.Id, Title: "Signup form"), project.MemberId));

        var changes = (await HistoryAsync(task.Id)).Select(e => Assert.Single(e.Changes)).ToList();
        Assert.Equal(2, changes.Count);
        Assert.Equal("Login page", changes[0].OldValue);
        Assert.Equal(changes[0].NewValue, changes[1].OldValue);
        Assert.Equal(changes[1].NewValue, (await SavedAsync(task.Id)).Title);
        Assert.Equal(new[] { "Login form", "Signup form" }, changes.Select(c => c.NewValue!).Order());
    }

    [Fact]
    public async Task The_same_move_or_assignment_sent_three_times_at_once_is_recorded_once()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await Task.WhenAll(
            MoveAsync(task.Id, project.InProgressColumnId, project.MemberId),
            MoveAsync(task.Id, project.InProgressColumnId, project.MemberId),
            MoveAsync(task.Id, project.InProgressColumnId, project.MemberId));
        await Task.WhenAll(
            AssignAsync(task.Id, writerId, project.MemberId),
            AssignAsync(task.Id, writerId, project.MemberId),
            AssignAsync(task.Id, writerId, project.MemberId));

        Assert.Equal(
            new[]
            {
                new Change(TaskHistoryField.Status, "BACKLOG", "IN_PROGRESS"),
                new Change(TaskHistoryField.AssigneeAdded, null, null, writerId)
            },
            (await HistoryAsync(task.Id)).Select(e => Assert.Single(e.Changes)));
    }

    private sealed record Change(TaskHistoryField Field, string? OldValue, string? NewValue, Guid? AssigneeId = null);

    private sealed record Entry(Guid? ActorId, DateTime CreatedAt, List<Change> Changes);

    private async Task<List<Entry>> HistoryAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        var entries = await db.taskHistory
            .Where(e => e.TaskId == taskId)
            .OrderBy(e => e.CreatedAt).ThenBy(e => e.Id)
            .Select(e => new
            {
                e.ActorId,
                e.CreatedAt,
                Changes = e.Changes.Select(c => new Change(c.Field, c.OldValue, c.NewValue, c.AssigneeId)).ToList()
            })
            .ToListAsync();

        return entries.Select(e => new Entry(e.ActorId, e.CreatedAt, e.Changes.OrderBy(c => c.Field).ToList())).ToList();
    }

    private async Task<List<NotificationType>> NotificationTypesAsync(TestProject project, Guid taskId, NotificationType type)
    {
        await using var db = database.CreateDbContext();
        return await db.notificationEvents
            .Where(e => e.ProjectId == project.ProjectId && e.TaskId == taskId && e.Type == type)
            .Select(e => e.Type)
            .ToListAsync();
    }

    private async Task<TaskItem> SavedAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().AsNoTracking().SingleAsync(t => t.Id == taskId);
    }

    private async Task<Guid> ColumnOfAsync(Guid taskId) => (await SavedAsync(taskId)).ColumnId;

    private async Task<List<Guid>> AssigneesAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().Where(t => t.Id == taskId).SelectMany(t => t.Assignees.Select(a => a.UserId)).ToListAsync();
    }

    private async Task WithFailingInsertAsync(string table, string condition, Func<Task> act)
    {
        var trigger = $"fail_{table}_{Guid.NewGuid():N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_task_history_insert() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while saving the history.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE INSERT ON {table}
            FOR EACH ROW WHEN ({condition})
            EXECUTE FUNCTION fail_task_history_insert();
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

    private async Task<Guid> AddColumnAsync(TestProject project, ColumnCategory category)
    {
        await using var db = database.CreateDbContext();
        var column = new BoardColumn
        {
            BoardId = project.BoardId,
            Name = category.ToString(),
            Category = category,
            Color = "#8A90A0",
            Position = "z" + category
        };
        db.boardColumns.Add(column);
        await db.SaveChangesAsync();
        return column.Id;
    }

    private async Task<TaskDto> CreateTaskAsync(
        TestProject project,
        string title,
        Guid? assigneeId = null,
        DateTimeOffset? start = null,
        DateTimeOffset? due = null,
        Guid? parentId = null,
        Guid? columnId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(
                new CreateTaskInput(project.BoardId, columnId, title, null, assigneeId, null, due, parentId, start),
                project.MemberId,
                CancellationToken.None);
    }

    private async Task BlockAsync(Guid blockingTaskId, Guid blockedTaskId)
    {
        await using var db = database.CreateDbContext();
        db.taskDependencies.Add(new TaskDependency(blockingTaskId, blockedTaskId));
        await db.SaveChangesAsync();
    }

    private async Task UpdateAsync(UpdateTaskInput input, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new UpdateTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskNotifier(db))
            .HandleAsync(input, userId, CancellationToken.None);
    }

    private async Task MoveAsync(Guid taskId, Guid columnId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new MoveTaskHandler(
                db,
                new TaskLookupService(db, new ProjectMembershipService(database)),
                new TaskPositionService(db),
                new TaskCompletionGuard(db),
                new TaskBlockerGuard(db),
                new TaskNotifier(db))
            .HandleAsync(new MoveTaskInput(taskId, columnId), userId, CancellationToken.None);
    }

    private async Task AssignAsync(Guid taskId, Guid assigneeId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        var membership = new ProjectMembershipService(database);
        await new AssignTaskHandler(db, new TaskLookupService(db, membership), membership, new TaskNotifier(db))
            .HandleAsync(new AssignTaskInput(taskId, assigneeId), userId, CancellationToken.None);
    }

    private async Task UnassignAsync(Guid taskId, Guid assigneeId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new UnassignTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskNotifier(db))
            .HandleAsync(new UnassignTaskInput(taskId, assigneeId), userId, CancellationToken.None);
    }

    private async Task CommentAsync(Guid taskId, Guid userId, string body)
    {
        await using var db = database.CreateDbContext();
        await new AddTaskCommentHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new AddTaskCommentInput(taskId, body), userId, CancellationToken.None);
    }

    private async Task RankAsync(Guid taskId, Guid afterTaskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new RankTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new RankTaskInput(taskId, afterTaskId), userId, CancellationToken.None);
    }
}
