using HotChocolate;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Notifications.GetNotifications;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.AssignTask;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.MoveTask;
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

namespace TaskTracker.API.Tests.Features.Notifications;

[Collection(nameof(PostgresCollection))]
public class GetNotificationsHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Lists_your_notifications_newest_first_with_the_event_the_task_and_who_did_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        var blocker = await CreateTaskAsync(project, "Login API");
        await BlockAsync(blocker.Id, task.Id);

        await AssignAsync(task.Id, writerId, project.MemberId);
        await MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId);
        await MoveAsync(blocker.Id, project.InProgressColumnId, project.MemberId);
        await UnassignAsync(task.Id, writerId, project.MemberId);

        var page = await GetAsync(writerId);

        Assert.Equal(
            new[] { NotificationType.TaskUnassigned, NotificationType.BlockingTaskReopened, NotificationType.BlockingTaskDone, NotificationType.TaskAssigned },
            page.Items.Select(n => n.Type));
        Assert.Equal(new[] { task.Id, blocker.Id, blocker.Id, task.Id }, page.Items.Select(n => n.Task!.Id));
        Assert.Equal(new[] { task.ReadableId, blocker.ReadableId, blocker.ReadableId, task.ReadableId }, page.Items.Select(n => n.Task!.ReadableId));
        Assert.Equal(new[] { "Login page", "Login API", "Login API", "Login page" }, page.Items.Select(n => n.Task!.Title));
        Assert.All(page.Items, n =>
        {
            Assert.Equal(project.ProjectId, n.Task!.ProjectId);
            Assert.Equal("Test project", n.Task.ProjectName);
            Assert.Equal(project.BoardId, n.Task.BoardId);
            Assert.Empty(n.DateChanges);
            Assert.Equal(project.MemberId, n.Actor!.Id);
            Assert.False(string.IsNullOrEmpty(n.Actor.Email));
        });
        Assert.Equal(page.Items.Select(n => n.CreatedAt).OrderDescending(), page.Items.Select(n => n.CreatedAt));
        Assert.Equal(await SavedTimesAsync(writerId), page.Items.Select(n => n.CreatedAt));
        Assert.Equal(4, page.TotalCount);
        Assert.Equal(1, page.Page);
        Assert.Equal(20, page.PageSize);
        Assert.Equal(1, page.TotalPages);
        Assert.False(page.HasNextPage);
        Assert.False(page.HasPreviousPage);
    }

    [Fact]
    public async Task Shows_only_the_notifications_of_the_user_asking()
    {
        var project = await GivenProjectAsync();
        var firstId = await GivenMemberAsync(project, ProjectRole.Writer);
        var secondId = await GivenMemberAsync(project, ProjectRole.Writer);
        var first = await CreateTaskAsync(project, "Login page", firstId);
        var second = await CreateTaskAsync(project, "Signup page", secondId);

        var firstPage = await GetAsync(firstId);
        var secondPage = await GetAsync(secondId);
        var ownerPage = await GetAsync(project.MemberId);

        Assert.Equal(first.Id, Assert.Single(firstPage.Items).Task!.Id);
        Assert.Equal(1, firstPage.TotalCount);
        Assert.Equal(second.Id, Assert.Single(secondPage.Items).Task!.Id);
        Assert.Equal(1, secondPage.TotalCount);
        Assert.Empty(ownerPage.Items);
        Assert.Equal(0, ownerPage.TotalCount);
    }

    [Fact]
    public async Task A_user_without_notifications_gets_an_empty_page()
    {
        Guid userId;
        await using (var db = database.CreateDbContext())
            userId = await TestData.CreateUserAsync(db);

        var page = await GetAsync(userId);

        Assert.Empty(page.Items);
        Assert.Equal(0, page.TotalCount);
        Assert.Equal(0, page.TotalPages);
        Assert.False(page.HasNextPage);
        Assert.False(page.HasPreviousPage);
    }

    [Fact]
    public async Task Splits_the_notifications_into_pages_newest_first()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var titles = Enumerable.Range(1, 25).Select(n => $"Task {n}").ToList();
        foreach (var title in titles)
            await CreateTaskAsync(project, title, writerId);

        var first = await GetAsync(writerId, page: 1, pageSize: 10);
        var second = await GetAsync(writerId, page: 2, pageSize: 10);
        var last = await GetAsync(writerId, page: 3, pageSize: 10);
        var beyond = await GetAsync(writerId, page: 4, pageSize: 10);

        Assert.Equal(titles.AsEnumerable().Reverse(), first.Items.Concat(second.Items).Concat(last.Items).Select(n => n.Task!.Title));
        Assert.Equal(new[] { 10, 10, 5 }, new[] { first, second, last }.Select(p => p.Items.Count));
        Assert.All(new[] { first, second, last, beyond }, p =>
        {
            Assert.Equal(25, p.TotalCount);
            Assert.Equal(3, p.TotalPages);
        });
        Assert.True(first.HasNextPage);
        Assert.False(first.HasPreviousPage);
        Assert.True(second.HasNextPage);
        Assert.True(second.HasPreviousPage);
        Assert.False(last.HasNextPage);
        Assert.True(last.HasPreviousPage);
        Assert.Empty(beyond.Items);
    }

    [Fact]
    public async Task A_new_notification_goes_on_top_and_pushes_the_others_one_place_down()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        for (var n = 1; n <= 4; n++)
            await CreateTaskAsync(project, $"Task {n}", writerId);
        var firstBefore = await GetAsync(writerId, page: 1, pageSize: 2);

        var added = await CreateTaskAsync(project, "Task 5", writerId);

        var firstAfter = await GetAsync(writerId, page: 1, pageSize: 2);
        var secondAfter = await GetAsync(writerId, page: 2, pageSize: 2);
        Assert.Equal(new[] { "Task 4", "Task 3" }, firstBefore.Items.Select(n => n.Task!.Title));
        Assert.Equal(new[] { "Task 5", "Task 4" }, firstAfter.Items.Select(n => n.Task!.Title));
        Assert.Equal(new[] { "Task 3", "Task 2" }, secondAfter.Items.Select(n => n.Task!.Title));
        Assert.Equal(added.Id, firstAfter.Items[0].Task!.Id);
        Assert.Equal(5, secondAfter.TotalCount);
    }

    [Fact]
    public async Task Notifications_saved_at_the_same_moment_keep_one_fixed_order()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        var lower = Guid.Parse("01a40000-0000-7000-8000-000000000001");
        var higher = Guid.Parse("01a40000-0000-7000-8000-000000000002");
        var firstEvent = Guid.NewGuid();
        var secondEvent = Guid.NewGuid();
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO notification_events ("Id", "ProjectId", "Type", "TaskId", "ActorId", "CreatedAt") VALUES
                    ({firstEvent}, {project.ProjectId}, 'TaskAssigned', {task.Id}, {project.MemberId}, '2026-12-05T10:00:00Z'),
                    ({secondEvent}, {project.ProjectId}, 'TaskUnassigned', {task.Id}, {project.MemberId}, '2026-12-05T10:00:00Z');
                INSERT INTO notifications ("Id", "EventId", "RecipientId", "CreatedAt") VALUES
                    ({lower}, {firstEvent}, {writerId}, '2026-12-05T10:00:00Z'),
                    ({higher}, {secondEvent}, {writerId}, '2026-12-05T10:00:00Z')
                """);

        var whole = await GetAsync(writerId);
        var first = await GetAsync(writerId, page: 1, pageSize: 1);
        var second = await GetAsync(writerId, page: 2, pageSize: 1);

        Assert.Equal(new[] { higher, lower }, whole.Items.Select(n => n.Id));
        Assert.Equal(higher, Assert.Single(first.Items).Id);
        Assert.Equal(lower, Assert.Single(second.Items).Id);
    }

    [Fact]
    public async Task After_leaving_the_project_the_notification_stays_without_the_task_or_who_did_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Secret launch plan");
        await AssignAsync(task.Id, writerId, project.MemberId);
        var before = Assert.Single((await GetAsync(writerId)).Items);

        await RemoveMemberAsync(project, writerId);

        var page = await GetAsync(writerId);
        var after = Assert.Single(page.Items);
        Assert.Equal(before.Id, after.Id);
        Assert.Equal(NotificationType.TaskAssigned, after.Type);
        Assert.Equal(before.CreatedAt, after.CreatedAt);
        Assert.Null(after.Task);
        Assert.Null(after.Actor);
        Assert.Equal(1, page.TotalCount);
    }

    [Fact]
    public async Task Added_back_to_the_project_the_task_and_who_did_it_show_again()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);
        await RemoveMemberAsync(project, writerId);
        await using (var db = database.CreateDbContext())
            await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader, writerId);

        var notification = Assert.Single((await GetAsync(writerId)).Items);

        Assert.Equal(task.Id, notification.Task!.Id);
        Assert.Equal(project.MemberId, notification.Actor!.Id);
    }

    [Fact]
    public async Task A_deleted_subtask_is_left_out_but_who_did_it_still_shows()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", writerId, parent.Id);

        await DeleteSubtaskAsync(subtask.Id, project.MemberId);

        var notification = Assert.Single((await GetAsync(writerId)).Items);
        Assert.Equal(NotificationType.TaskAssigned, notification.Type);
        Assert.Null(notification.Task);
        Assert.Equal(project.MemberId, notification.Actor!.Id);
    }

    [Fact]
    public async Task A_task_on_a_deleted_board_is_left_out_but_who_did_it_still_shows()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        await CreateTaskAsync(project, "Login page", writerId);
        await using (var db = database.CreateDbContext())
            await db.boards.Where(b => b.Id == project.BoardId)
                .ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));

        var notification = Assert.Single((await GetAsync(writerId)).Items);

        Assert.Null(notification.Task);
        Assert.Equal(project.MemberId, notification.Actor!.Id);
    }

    [Fact]
    public async Task A_deleted_project_shows_neither_the_task_nor_who_did_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        await CreateTaskAsync(project, "Login page", writerId);
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var page = await GetAsync(writerId);

        var notification = Assert.Single(page.Items);
        Assert.Equal(NotificationType.TaskAssigned, notification.Type);
        Assert.Null(notification.Task);
        Assert.Null(notification.Actor);
        Assert.Equal(1, page.TotalCount);
    }

    [Fact]
    public async Task Leaving_one_project_hides_only_the_notifications_of_that_project()
    {
        var kept = await GivenProjectAsync();
        var left = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(kept, ProjectRole.Writer);
        await using (var db = database.CreateDbContext())
            await TestData.AddMemberAsync(db, left.ProjectId, ProjectRole.Writer, writerId);
        var keptTask = await CreateTaskAsync(kept, "Login page", writerId);
        await CreateTaskAsync(left, "Secret launch plan", writerId);

        await RemoveMemberAsync(left, writerId);

        var page = await GetAsync(writerId);
        Assert.Equal(2, page.TotalCount);
        Assert.Null(page.Items[0].Task);
        Assert.Null(page.Items[0].Actor);
        Assert.Equal(keptTask.Id, page.Items[1].Task!.Id);
        Assert.Equal(kept.MemberId, page.Items[1].Actor!.Id);
    }

    [Fact]
    public async Task The_task_is_shown_as_it_is_now()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);
        await using (var db = database.CreateDbContext())
            await db.Set<TaskItem>().Where(t => t.Id == task.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.Title, "Login and signup page"));

        var notification = Assert.Single((await GetAsync(writerId)).Items);

        Assert.Equal("Login and signup page", notification.Task!.Title);
        Assert.Equal(task.ReadableId, notification.Task.ReadableId);
    }

    [Fact]
    public async Task Who_did_it_is_left_out_once_their_account_is_deleted()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var actorId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        await AssignAsync(task.Id, writerId, actorId);
        await using (var db = database.CreateDbContext())
        {
            await db.projectMembers.Where(m => m.UserId == actorId).ExecuteDeleteAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"AspNetUsers\" WHERE \"Id\" = {actorId}");
        }

        var notification = Assert.Single((await GetAsync(writerId)).Items);

        Assert.Null(notification.Actor);
        Assert.Equal(task.Id, notification.Task!.Id);
    }

    [Fact]
    public async Task A_date_change_shows_which_dates_changed_from_which_day_to_which_day()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", writerId);
        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: December(5)), project.MemberId);

        await UpdateAsync(new UpdateTaskInput(task.Id, StartDate: December(1), DueDate: new Optional<DateTimeOffset?>(null)), project.MemberId);

        var page = await GetAsync(writerId);
        Assert.Equal(
            new[] { NotificationType.TaskDatesChanged, NotificationType.TaskDatesChanged, NotificationType.TaskAssigned },
            page.Items.Select(n => n.Type));
        Assert.Equal(
            new[]
            {
                new NotificationDateChangeNode(TaskDateField.StartDate, null, December(1).UtcDateTime),
                new NotificationDateChangeNode(TaskDateField.DueDate, December(5).UtcDateTime, null)
            },
            page.Items[0].DateChanges);
        Assert.Equal(
            new[] { new NotificationDateChangeNode(TaskDateField.DueDate, null, December(5).UtcDateTime) },
            page.Items[1].DateChanges);
        Assert.Empty(page.Items[2].DateChanges);
        Assert.All(page.Items, n =>
        {
            Assert.Equal(task.Id, n.Task!.Id);
            Assert.Equal(project.MemberId, n.Actor!.Id);
        });
    }

    [Fact]
    public async Task After_leaving_the_project_the_date_changes_are_hidden_with_the_task()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Secret launch plan", writerId);
        await UpdateAsync(new UpdateTaskInput(task.Id, DueDate: December(5)), project.MemberId);

        await RemoveMemberAsync(project, writerId);

        var changed = (await GetAsync(writerId)).Items[0];
        Assert.Equal(NotificationType.TaskDatesChanged, changed.Type);
        Assert.Null(changed.Task);
        Assert.Null(changed.Actor);
        Assert.Empty(changed.DateChanges);
    }

    [Fact]
    public async Task The_date_changes_of_a_deleted_subtask_are_hidden_with_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", writerId, parent.Id);
        await UpdateAsync(new UpdateTaskInput(subtask.Id, DueDate: December(5)), project.MemberId);

        await DeleteSubtaskAsync(subtask.Id, project.MemberId);

        var changed = (await GetAsync(writerId)).Items[0];
        Assert.Equal(NotificationType.TaskDatesChanged, changed.Type);
        Assert.Null(changed.Task);
        Assert.Equal(project.MemberId, changed.Actor!.Id);
        Assert.Empty(changed.DateChanges);
    }

    [Fact]
    public async Task A_notification_saved_while_the_page_is_read_is_counted_on_the_next_read_only()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        await CreateTaskAsync(project, "Login page", writerId);
        var factory = new ChangeAfterQuery(
            database,
            IsTheCount,
            () => CreateTaskAsync(project, "Signup page", writerId));

        var during = await new GetNotificationsHandler(factory).HandleAsync(writerId, 1, 20, CancellationToken.None);
        var after = await GetAsync(writerId);

        Assert.Equal(1, during.TotalCount);
        Assert.Equal("Login page", Assert.Single(during.Items).Task!.Title);
        Assert.Equal(2, after.TotalCount);
        Assert.Equal(new[] { "Signup page", "Login page" }, after.Items.Select(n => n.Task!.Title));
    }

    [Fact]
    public async Task A_member_removed_while_the_page_is_read_gets_one_consistent_answer_and_loses_the_task_on_the_next_read()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Secret launch plan", writerId);
        var factory = new ChangeAfterQuery(
            database,
            IsTheCount,
            () => RemoveMemberAsync(project, writerId));

        var during = Assert.Single((await new GetNotificationsHandler(factory).HandleAsync(writerId, 1, 20, CancellationToken.None)).Items);
        var after = Assert.Single((await GetAsync(writerId)).Items);

        Assert.Equal(task.Id, during.Task!.Id);
        Assert.Equal(project.MemberId, during.Actor!.Id);
        Assert.Null(after.Task);
        Assert.Null(after.Actor);
    }

    [Fact]
    public async Task A_task_deleted_while_the_page_is_read_gets_one_consistent_answer_and_is_left_out_on_the_next_read()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", writerId, parent.Id);
        var factory = new ChangeAfterQuery(
            database,
            IsTheCount,
            () => DeleteSubtaskAsync(subtask.Id, project.MemberId));

        var during = Assert.Single((await new GetNotificationsHandler(factory).HandleAsync(writerId, 1, 20, CancellationToken.None)).Items);
        var after = Assert.Single((await GetAsync(writerId)).Items);

        Assert.Equal(subtask.Id, during.Task!.Id);
        Assert.Null(after.Task);
        Assert.Equal(project.MemberId, after.Actor!.Id);
    }

    [Theory]
    [InlineData(0, 20, "Page must be 1 or more.")]
    [InlineData(1, 0, "Page size must be between 1 and 100.")]
    [InlineData(1, 101, "Page size must be between 1 and 100.")]
    public async Task A_page_or_page_size_out_of_range_is_refused(int page, int pageSize, string message)
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => GetAsync(project.MemberId, page, pageSize));

        Assert.Equal(message, error.Message);
    }

    private static bool IsTheCount(string sql) => sql.Contains("count(*)") && sql.Contains("FROM notifications");

    private sealed class ChangeAfterQuery(PostgresFixture database, Func<string, bool> matches, Func<Task> change)
        : IDbContextFactory<ApplicationDbContext>
    {
        public ApplicationDbContext CreateDbContext() => database.CreateDbContext(new RunOnceAfterQuery(matches, change));
    }

    private async Task<List<DateTime>> SavedTimesAsync(Guid recipientId)
    {
        await using var db = database.CreateDbContext();
        return await db.notifications
            .Where(n => n.RecipientId == recipientId)
            .OrderByDescending(n => n.CreatedAt)
            .Select(n => n.CreatedAt)
            .ToListAsync();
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

    private async Task<TaskDto> CreateTaskAsync(TestProject project, string title, Guid? assigneeId = null, Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(
                new CreateTaskInput(project.BoardId, null, title, null, assigneeId, null, null, parentId),
                project.MemberId,
                CancellationToken.None);
    }

    private async Task BlockAsync(Guid blockingTaskId, Guid blockedTaskId)
    {
        await using var db = database.CreateDbContext();
        db.taskDependencies.Add(new TaskDependency(blockingTaskId, blockedTaskId));
        await db.SaveChangesAsync();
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

    private async Task UpdateAsync(UpdateTaskInput input, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new UpdateTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskNotifier(db))
            .HandleAsync(input, userId, CancellationToken.None);
    }

    private static DateTimeOffset December(int day) => new(2026, 12, day, 0, 0, 0, TimeSpan.Zero);

    private async Task DeleteSubtaskAsync(Guid taskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), userId, CancellationToken.None);
    }

    private async Task RemoveMemberAsync(TestProject project, Guid memberId)
    {
        await using var db = database.CreateDbContext();
        await new RemoveProjectMemberHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new RemoveProjectMemberInput(project.ProjectId, memberId), project.MemberId, CancellationToken.None);
    }

    private Task<NotificationPage> GetAsync(Guid userId, int page = 1, int pageSize = 20) =>
        new GetNotificationsHandler(database).HandleAsync(userId, page, pageSize, CancellationToken.None);
}
