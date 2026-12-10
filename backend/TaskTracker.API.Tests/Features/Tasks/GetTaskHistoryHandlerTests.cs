using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.AssignTask;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.GetTaskHistory;
using TaskTracker.API.Features.Tasks.MoveTask;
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
public class GetTaskHistoryHandlerTests(PostgresFixture database)
{
    private static readonly DateTimeOffset December5 = new(2026, 12, 5, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Lists_the_history_of_the_task_newest_first_with_who_changed_what_and_when()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        var other = await CreateTaskAsync(project, "Signup page");
        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login form", DueDate: December5), writerId);
        await MoveAsync(task.Id, project.InProgressColumnId, project.MemberId);
        await AssignAsync(task.Id, writerId, project.MemberId);
        await UpdateAsync(new UpdateTaskInput(other.Id, Title: "Signup form"), project.MemberId);

        var page = await GetAsync(task.Id, project.MemberId);

        Assert.Equal(3, page.TotalCount);
        Assert.Equal(1, page.TotalPages);
        Assert.False(page.HasNextPage);
        Assert.False(page.HasPreviousPage);
        Assert.All(page.Items, e => Assert.Equal(task.Id, e.TaskId));
        Assert.Equal(new[] { project.MemberId, project.MemberId, writerId }, page.Items.Select(e => e.Actor!.Id));
        Assert.All(page.Items, e => Assert.False(string.IsNullOrEmpty(e.Actor!.Email)));
        Assert.Equal(page.Items.Select(e => e.CreatedAt).OrderDescending(), page.Items.Select(e => e.CreatedAt));

        var assigned = Assert.Single(page.Items[0].Changes);
        Assert.Equal((TaskHistoryField.AssigneeAdded, (string?)null, (string?)null), (assigned.Field, assigned.OldValue, assigned.NewValue));
        Assert.Equal(writerId, assigned.Assignee!.Id);
        Assert.False(string.IsNullOrEmpty(assigned.Assignee.Email));

        Assert.Equal(
            new[] { new TaskFieldChangeNode(TaskHistoryField.Status, "BACKLOG", "IN_PROGRESS", null) },
            page.Items[1].Changes);
        Assert.Equal(
            new[]
            {
                new TaskFieldChangeNode(TaskHistoryField.Title, "Login page", "Login form", null),
                new TaskFieldChangeNode(TaskHistoryField.DueDate, null, "2026-12-05", null)
            },
            page.Items[2].Changes);
    }

    [Fact]
    public async Task A_task_without_history_gives_an_empty_page()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        var page = await GetAsync(task.Id, project.MemberId);

        Assert.Empty(page.Items);
        Assert.Equal(0, page.TotalCount);
        Assert.Equal(0, page.TotalPages);
        Assert.False(page.HasNextPage);
    }

    [Fact]
    public async Task Splits_the_history_into_pages_in_the_same_order()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Title 0");
        var titles = Enumerable.Range(1, 25).Select(n => $"Title {n}").ToList();
        foreach (var title in titles)
            await UpdateAsync(new UpdateTaskInput(task.Id, Title: title), project.MemberId);

        var first = await GetAsync(task.Id, project.MemberId, page: 1, pageSize: 10);
        var second = await GetAsync(task.Id, project.MemberId, page: 2, pageSize: 10);
        var last = await GetAsync(task.Id, project.MemberId, page: 3, pageSize: 10);
        var beyond = await GetAsync(task.Id, project.MemberId, page: 4, pageSize: 10);

        Assert.Equal(
            Enumerable.Reverse(titles),
            first.Items.Concat(second.Items).Concat(last.Items).Select(e => Assert.Single(e.Changes).NewValue));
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
    public async Task Entries_saved_at_the_same_moment_keep_one_fixed_order()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var lower = Guid.Parse("01a30000-0000-7000-8000-000000000001");
        var higher = Guid.Parse("01a30000-0000-7000-8000-000000000002");
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO task_history ("Id", "TaskId", "ActorId", "CreatedAt") VALUES
                    ({lower}, {task.Id}, {project.MemberId}, '2026-12-05T10:00:00Z'),
                    ({higher}, {task.Id}, {project.MemberId}, '2026-12-05T10:00:00Z');
                INSERT INTO task_field_changes ("Id", "EntryId", "Field", "OldValue", "NewValue", "CreatedAt") VALUES
                    ({Guid.NewGuid()}, {lower}, 'Title', 'A', 'B', '2026-12-05T10:00:00Z'),
                    ({Guid.NewGuid()}, {higher}, 'Title', 'B', 'C', '2026-12-05T10:00:00Z');
                """);

        var whole = await GetAsync(task.Id, project.MemberId);
        var first = await GetAsync(task.Id, project.MemberId, page: 1, pageSize: 1);
        var second = await GetAsync(task.Id, project.MemberId, page: 2, pageSize: 1);

        Assert.Equal(new[] { higher, lower }, whole.Items.Select(e => e.Id));
        Assert.Equal(higher, Assert.Single(first.Items).Id);
        Assert.Equal(lower, Assert.Single(second.Items).Id);
    }

    [Theory]
    [InlineData(ProjectRole.Reader)]
    [InlineData(ProjectRole.Writer)]
    public async Task Every_member_can_read_the_history(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login form"), project.MemberId);
        var memberId = await GivenMemberAsync(project, role);

        var page = await GetAsync(task.Id, memberId);

        Assert.Equal("Login form", Assert.Single(Assert.Single(page.Items).Changes).NewValue);
    }

    [Fact]
    public async Task The_changes_of_a_member_who_left_still_show_who_made_them()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        await AssignAsync(task.Id, writerId, writerId);
        await RemoveMemberAsync(project, writerId);

        var entry = Assert.Single((await GetAsync(task.Id, project.MemberId)).Items);

        Assert.Equal(writerId, entry.Actor!.Id);
        Assert.Equal(writerId, Assert.Single(entry.Changes).Assignee!.Id);
    }

    [Fact]
    public async Task A_deleted_account_shows_as_nobody()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        await AssignAsync(task.Id, writerId, writerId);
        await using (var db = database.CreateDbContext())
        {
            await db.projectMembers.Where(m => m.UserId == writerId).ExecuteDeleteAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"AspNetUsers\" WHERE \"Id\" = {writerId}");
        }

        var entry = Assert.Single((await GetAsync(task.Id, project.MemberId)).Items);

        Assert.Null(entry.Actor);
        var change = Assert.Single(entry.Changes);
        Assert.Equal(TaskHistoryField.AssigneeAdded, change.Field);
        Assert.Null(change.Assignee);
    }

    [Theory]
    [InlineData(0, 20, "Page must be 1 or more.")]
    [InlineData(1, 0, "Page size must be between 1 and 100.")]
    [InlineData(1, 101, "Page size must be between 1 and 100.")]
    public async Task A_page_or_page_size_out_of_range_is_refused(int page, int pageSize, string message)
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => GetAsync(task.Id, project.MemberId, page, pageSize));

        Assert.Equal(message, error.Message);
    }

    [Fact]
    public async Task Someone_outside_the_project_gets_not_found()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Secret launch plan");
        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Launch plan"), project.MemberId);
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(task.Id, other.MemberId));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_member_who_was_removed_can_no_longer_read_the_history()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var task = await CreateTaskAsync(project, "Login page");
        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login form"), writerId);
        await RemoveMemberAsync(project, writerId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(task.Id, writerId));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task An_unknown_task_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(unknownId, project.MemberId));

        Assert.Equal($"Task '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task The_history_of_a_deleted_subtask_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", parent.Id);
        await UpdateAsync(new UpdateTaskInput(subtask.Id, Title: "Login form tests"), project.MemberId);
        await DeleteSubtaskAsync(subtask.Id, project.MemberId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(subtask.Id, project.MemberId));

        Assert.Equal($"Task '{subtask.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task The_history_of_a_task_in_a_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login form"), project.MemberId);
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(task.Id, project.MemberId));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_change_saved_while_the_page_is_read_is_counted_on_the_next_read_only()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await UpdateAsync(new UpdateTaskInput(task.Id, Title: "Login form"), project.MemberId);
        var factory = new ChangeAfterQuery(
            database,
            IsTheCount,
            () => UpdateAsync(new UpdateTaskInput(task.Id, Title: "Signup form"), project.MemberId));

        var during = await new GetTaskHistoryHandler(factory, new ProjectMembershipService(database))
            .HandleAsync(task.Id, project.MemberId, 1, 20, CancellationToken.None);
        var after = await GetAsync(task.Id, project.MemberId);

        Assert.Equal(1, during.TotalCount);
        Assert.Equal("Login form", Assert.Single(Assert.Single(during.Items).Changes).NewValue);
        Assert.Equal(2, after.TotalCount);
        Assert.Equal(new[] { "Signup form", "Login form" }, after.Items.Select(e => Assert.Single(e.Changes).NewValue));
    }

    private static bool IsTheCount(string sql) => sql.Contains("count(*)") && sql.Contains("FROM task_history");

    private sealed class ChangeAfterQuery(PostgresFixture database, Func<string, bool> matches, Func<Task> change)
        : IDbContextFactory<ApplicationDbContext>
    {
        public ApplicationDbContext CreateDbContext() => database.CreateDbContext(new RunOnceAfterQuery(matches, change));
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

    private async Task<TaskDto> CreateTaskAsync(TestProject project, string title, Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(
                new CreateTaskInput(project.BoardId, project.BacklogColumnId, title, null, null, null, null, parentId),
                project.MemberId,
                CancellationToken.None);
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

    private Task<TaskHistoryPage> GetAsync(Guid taskId, Guid userId, int page = 1, int pageSize = 20) =>
        new GetTaskHistoryHandler(database, new ProjectMembershipService(database))
            .HandleAsync(taskId, userId, page, pageSize, CancellationToken.None);
}
