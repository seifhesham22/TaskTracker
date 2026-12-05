using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.AssignTask;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.MoveTask;
using TaskTracker.API.Features.Tasks.UnassignTask;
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
public class TaskNotificationTests(PostgresFixture database)
{
    [Fact]
    public async Task Assigning_someone_notifies_that_person_once_with_the_task_and_who_did_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await AssignAsync(task.Id, writerId, project.MemberId);

        var saved = Assert.Single(await SavedAsync(project));
        Assert.Equal(new Saved(NotificationType.TaskAssigned, task.Id, writerId, project.MemberId), saved);
    }

    [Fact]
    public async Task Assigning_yourself_notifies_nobody()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        await AssignAsync(task.Id, project.MemberId, project.MemberId);

        Assert.Empty(await SavedAsync(project));
    }

    [Fact]
    public async Task Assigning_someone_who_is_already_assigned_adds_no_second_notification()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await AssignAsync(task.Id, writerId, project.MemberId);
        await AssignAsync(task.Id, writerId, project.MemberId);

        Assert.Single(await SavedAsync(project));
    }

    [Fact]
    public async Task With_several_assignees_only_the_person_added_or_removed_is_notified()
    {
        var project = await GivenProjectAsync();
        var first = await GivenMemberAsync(project, ProjectRole.Writer);
        var second = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await AssignAsync(task.Id, first, project.MemberId);
        await AssignAsync(task.Id, second, project.MemberId);
        await UnassignAsync(task.Id, first, project.MemberId);

        Assert.Equal(
            new[]
            {
                new Saved(NotificationType.TaskAssigned, task.Id, first, project.MemberId),
                new Saved(NotificationType.TaskAssigned, task.Id, second, project.MemberId),
                new Saved(NotificationType.TaskUnassigned, task.Id, first, project.MemberId)
            },
            await SavedAsync(project));
    }

    [Fact]
    public async Task Each_real_change_is_its_own_notification_so_assigning_again_after_a_removal_notifies_again()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await AssignAsync(task.Id, writerId, project.MemberId);
        await UnassignAsync(task.Id, writerId, project.MemberId);
        await AssignAsync(task.Id, writerId, project.MemberId);

        Assert.Equal(
            new[] { NotificationType.TaskAssigned, NotificationType.TaskUnassigned, NotificationType.TaskAssigned },
            (await SavedAsync(project)).Select(n => n.Type));
        Assert.Equal(3, await EventCountAsync(project));
    }

    [Fact]
    public async Task Unassigning_someone_who_is_not_assigned_or_unassigning_yourself_notifies_nobody()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page", assigneeId: project.MemberId);

        await UnassignAsync(task.Id, writerId, project.MemberId);
        await UnassignAsync(task.Id, project.MemberId, project.MemberId);

        Assert.Empty(await SavedAsync(project));
    }

    [Fact]
    public async Task Creating_a_task_for_someone_notifies_them_and_creating_it_for_yourself_or_nobody_does_not()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);

        var forWriter = await CreateTaskAsync(project, "For the writer", assigneeId: writerId);
        await CreateTaskAsync(project, "For me", assigneeId: project.MemberId);
        await CreateTaskAsync(project, "For nobody");

        var saved = Assert.Single(await SavedAsync(project));
        Assert.Equal(new Saved(NotificationType.TaskAssigned, forWriter.Id, writerId, project.MemberId), saved);
    }

    [Fact]
    public async Task A_blocking_task_that_is_done_notifies_each_assignee_of_the_open_tasks_it_blocks_once()
    {
        var project = await GivenProjectAsync();
        var first = await GivenMemberAsync(project, ProjectRole.Writer);
        var second = await GivenMemberAsync(project, ProjectRole.Writer);
        var third = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blockedA = await CreateTaskAsync(project, "Login page", assigneeId: first);
        var blockedB = await CreateTaskAsync(project, "Sign-up page", assigneeId: second);
        await AssignAsync(blockedA.Id, second, project.MemberId);
        await AssignAsync(blockedB.Id, third, project.MemberId);
        await BlockAsync(blocker.Id, blockedA.Id);
        await BlockAsync(blocker.Id, blockedB.Id);
        var assignments = (await SavedAsync(project)).Count;

        await MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId);

        var saved = (await SavedAsync(project)).Skip(assignments).ToList();
        Assert.All(saved, n => Assert.Equal(NotificationType.BlockingTaskDone, n.Type));
        Assert.All(saved, n => Assert.Equal(blocker.Id, n.TaskId));
        Assert.All(saved, n => Assert.Equal(project.MemberId, n.ActorId));
        Assert.Equal(new[] { first, second, third }.Order(), saved.Select(n => n.RecipientId).Order());
        Assert.Equal(assignments + 1, await EventCountAsync(project));
    }

    [Fact]
    public async Task The_member_who_finished_the_blocking_task_is_not_notified_about_it()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: writerId);
        await AssignAsync(blocked.Id, project.MemberId, project.MemberId);
        await BlockAsync(blocker.Id, blocked.Id);

        await MoveAsync(blocker.Id, project.DoneColumnId, writerId);

        var done = (await SavedAsync(project)).Where(n => n.Type == NotificationType.BlockingTaskDone).ToList();
        Assert.Equal(new Saved(NotificationType.BlockingTaskDone, blocker.Id, project.MemberId, writerId), Assert.Single(done));
    }

    [Fact]
    public async Task A_blocking_task_moved_back_out_of_done_notifies_that_it_blocks_again()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: writerId);
        await BlockAsync(blocker.Id, blocked.Id);

        await MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId);
        await MoveAsync(blocker.Id, project.InProgressColumnId, project.MemberId);

        Assert.Equal(
            new[] { NotificationType.TaskAssigned, NotificationType.BlockingTaskDone, NotificationType.BlockingTaskReopened },
            (await SavedAsync(project)).Select(n => n.Type));
    }

    [Fact]
    public async Task A_done_blocking_task_that_is_cancelled_blocks_again_and_notifies_that()
    {
        var project = await GivenProjectAsync();
        var cancelled = await AddCancelledColumnAsync(project);
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API", project.DoneColumnId);
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: writerId);
        await BlockAsync(blocker.Id, blocked.Id);

        await MoveAsync(blocker.Id, cancelled, project.MemberId);

        Assert.Equal(NotificationType.BlockingTaskReopened, (await SavedAsync(project)).Last().Type);
    }

    [Fact]
    public async Task Status_changes_that_do_not_finish_or_reopen_a_blocking_task_notify_nobody()
    {
        var project = await GivenProjectAsync();
        var cancelled = await AddCancelledColumnAsync(project);
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: writerId);
        await BlockAsync(blocker.Id, blocked.Id);
        var before = await SavedAsync(project);

        await MoveAsync(blocker.Id, project.InProgressColumnId, project.MemberId);
        await MoveAsync(blocker.Id, project.BacklogColumnId, project.MemberId);
        await MoveAsync(blocker.Id, cancelled, project.MemberId);
        await MoveAsync(blocker.Id, project.BacklogColumnId, project.MemberId);

        Assert.Equal(before, await SavedAsync(project));
    }

    [Fact]
    public async Task Finishing_a_task_that_blocks_nothing_notifies_nobody()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Alone", assigneeId: writerId);

        await MoveAsync(task.Id, project.DoneColumnId, project.MemberId);

        Assert.Equal(NotificationType.TaskAssigned, Assert.Single(await SavedAsync(project)).Type);
    }

    [Fact]
    public async Task Assignees_of_blocked_tasks_that_are_done_cancelled_or_deleted_are_not_notified()
    {
        var project = await GivenProjectAsync();
        var cancelledColumn = await AddCancelledColumnAsync(project);
        var openId = await GivenMemberAsync(project, ProjectRole.Writer);
        var doneId = await GivenMemberAsync(project, ProjectRole.Writer);
        var cancelledId = await GivenMemberAsync(project, ProjectRole.Writer);
        var deletedId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var open = await CreateTaskAsync(project, "Open", assigneeId: openId);
        var done = await CreateTaskAsync(project, "Done", project.DoneColumnId, assigneeId: doneId);
        var cancelled = await CreateTaskAsync(project, "Cancelled", cancelledColumn, assigneeId: cancelledId);
        var deleted = await CreateTaskAsync(project, "Deleted", assigneeId: deletedId);
        foreach (var blocked in new[] { open, done, cancelled, deleted })
            await BlockAsync(blocker.Id, blocked.Id);
        await using (var db = database.CreateDbContext())
            await db.Set<TaskItem>().Where(t => t.Id == deleted.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));

        await MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId);

        var notified = (await SavedAsync(project)).Where(n => n.Type == NotificationType.BlockingTaskDone);
        Assert.Equal(openId, Assert.Single(notified).RecipientId);
    }

    [Fact]
    public async Task Someone_who_left_the_project_is_not_notified_any_more()
    {
        var project = await GivenProjectAsync();
        var stayerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var leaverId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: stayerId);
        await AssignAsync(blocked.Id, leaverId, project.MemberId);
        await BlockAsync(blocker.Id, blocked.Id);
        await RemoveMemberAsync(project, leaverId);
        var before = (await SavedAsync(project)).Count;

        await MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId);
        await UnassignAsync(blocked.Id, leaverId, project.MemberId);

        var added = (await SavedAsync(project)).Skip(before).ToList();
        Assert.Equal(new Saved(NotificationType.BlockingTaskDone, blocker.Id, stayerId, project.MemberId), Assert.Single(added));
    }

    [Fact]
    public async Task A_refused_change_notifies_nobody()
    {
        var project = await GivenProjectAsync();
        var readerId = await GivenMemberAsync(project, ProjectRole.Reader);
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page");
        await BlockAsync(blocker.Id, blocked.Id);
        await AssignAsync(blocker.Id, writerId, project.MemberId);
        var before = await SavedAsync(project);

        await Assert.ThrowsAsync<ForbiddenException>(() => AssignAsync(blocked.Id, writerId, readerId));
        await Assert.ThrowsAsync<ForbiddenException>(() => UnassignAsync(blocker.Id, writerId, readerId));
        await Assert.ThrowsAsync<ForbiddenException>(() => MoveAsync(blocker.Id, project.DoneColumnId, readerId));
        await Assert.ThrowsAsync<BlockedTaskException>(() => MoveAsync(blocked.Id, project.DoneColumnId, project.MemberId));

        Assert.Equal(before, await SavedAsync(project));
    }

    [Fact]
    public async Task When_saving_the_notification_fails_the_assignment_is_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await WithFailingInsertAsync("notifications", "RecipientId", writerId, () =>
            Assert.ThrowsAsync<DbUpdateException>(() => AssignAsync(task.Id, writerId, project.MemberId)));

        Assert.Empty(await SavedAsync(project));
        await using var db = database.CreateDbContext();
        Assert.False(await db.assignees.AnyAsync(a => a.TaskId == task.Id));
    }

    [Fact]
    public async Task When_saving_the_notification_fails_the_move_is_not_saved_either()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: writerId);
        await BlockAsync(blocker.Id, blocked.Id);
        var before = await SavedAsync(project);

        await WithFailingInsertAsync("notification_events", "TaskId", blocker.Id, () =>
            Assert.ThrowsAsync<DbUpdateException>(() => MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId)));

        Assert.Equal(before, await SavedAsync(project));
        await using var db = database.CreateDbContext();
        Assert.Equal(project.BacklogColumnId, await db.Set<TaskItem>().Where(t => t.Id == blocker.Id).Select(t => t.ColumnId).SingleAsync());
    }

    [Fact]
    public async Task The_same_assignment_sent_twice_at_once_notifies_once()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");

        await Task.WhenAll(
            AssignAsync(task.Id, writerId, project.MemberId),
            AssignAsync(task.Id, writerId, project.MemberId),
            AssignAsync(task.Id, writerId, project.MemberId));

        Assert.Single(await SavedAsync(project));
        await using var db = database.CreateDbContext();
        Assert.Equal(1, await db.assignees.CountAsync(a => a.TaskId == task.Id));
    }

    [Fact]
    public async Task The_same_move_sent_twice_at_once_notifies_once()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var blocker = await CreateTaskAsync(project, "API");
        var blocked = await CreateTaskAsync(project, "Login page", assigneeId: writerId);
        await BlockAsync(blocker.Id, blocked.Id);

        await Task.WhenAll(
            MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId),
            MoveAsync(blocker.Id, project.DoneColumnId, project.MemberId));

        Assert.Single(await SavedAsync(project), n => n.Type == NotificationType.BlockingTaskDone);
    }

    private sealed record Saved(NotificationType Type, Guid TaskId, Guid RecipientId, Guid? ActorId);

    private async Task WithFailingInsertAsync(string table, string column, Guid value, Func<Task> act)
    {
        var trigger = $"fail_{table}_{value:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_notification_insert() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while saving the notification.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE INSERT ON {table}
            FOR EACH ROW WHEN (NEW."{column}" = '{value}')
            EXECUTE FUNCTION fail_notification_insert();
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

    private async Task<List<Saved>> SavedAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.notifications
            .Where(n => n.Event.ProjectId == project.ProjectId)
            .OrderBy(n => n.Event.CreatedAt).ThenBy(n => n.EventId).ThenBy(n => n.Id)
            .Select(n => new Saved(n.Event.Type, n.Event.TaskId, n.RecipientId, n.Event.ActorId))
            .ToListAsync();
    }

    private async Task<int> EventCountAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.notificationEvents.CountAsync(e => e.ProjectId == project.ProjectId);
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

    private async Task<Guid> AddCancelledColumnAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var column = new BoardColumn
        {
            BoardId = project.BoardId,
            Name = "Cancelled",
            Category = ColumnCategory.Cancelled,
            Color = "#8A90A0",
            Position = "z"
        };
        db.boardColumns.Add(column);
        await db.SaveChangesAsync();
        return column.Id;
    }

    private async Task<TaskDto> CreateTaskAsync(TestProject project, string title, Guid? columnId = null, Guid? assigneeId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(
                new CreateTaskInput(project.BoardId, columnId, title, null, assigneeId, null, null),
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

    private async Task RemoveMemberAsync(TestProject project, Guid memberId)
    {
        await using var db = database.CreateDbContext();
        await new RemoveProjectMemberHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new RemoveProjectMemberInput(project.ProjectId, memberId), project.MemberId, CancellationToken.None);
    }
}
