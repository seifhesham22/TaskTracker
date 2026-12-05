using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.AddTaskComment;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.GetTaskComments;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Tasks;

[Collection(nameof(PostgresCollection))]
public class GetTaskCommentsHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Lists_the_comments_of_the_task_oldest_first_with_their_author_and_time()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var other = await CreateTaskAsync(project, "Signup page");
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);
        var first = await AddAsync(task.Id, project.MemberId, "First");
        var second = await AddAsync(task.Id, writerId, "Second");
        var third = await AddAsync(task.Id, project.MemberId, "Third");
        await AddAsync(other.Id, project.MemberId, "On another task");

        var page = await GetAsync(task.Id, project.MemberId);

        Assert.Equal(new[] { first.Id, second.Id, third.Id }, page.Items.Select(c => c.Id));
        Assert.Equal(new[] { "First", "Second", "Third" }, page.Items.Select(c => c.Body));
        Assert.Equal(new[] { project.MemberId, writerId, project.MemberId }, page.Items.Select(c => c.Author.Id));
        Assert.All(page.Items, c => Assert.False(string.IsNullOrEmpty(c.Author.Email)));
        Assert.Equal(new[] { first.CreatedAt, second.CreatedAt, third.CreatedAt }, page.Items.Select(c => c.CreatedAt));
        Assert.All(page.Items, c => Assert.Equal(task.Id, c.TaskId));
        Assert.Equal(3, page.TotalCount);
        Assert.Equal(1, page.Page);
        Assert.Equal(20, page.PageSize);
        Assert.Equal(1, page.TotalPages);
        Assert.False(page.HasNextPage);
        Assert.False(page.HasPreviousPage);
    }

    [Fact]
    public async Task A_task_without_comments_gives_an_empty_page()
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
    public async Task Splits_the_comments_into_pages_in_the_same_order()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var bodies = Enumerable.Range(1, 25).Select(n => $"Comment {n}").ToList();
        foreach (var body in bodies)
            await AddAsync(task.Id, project.MemberId, body);

        var first = await GetAsync(task.Id, project.MemberId, page: 1, pageSize: 10);
        var second = await GetAsync(task.Id, project.MemberId, page: 2, pageSize: 10);
        var last = await GetAsync(task.Id, project.MemberId, page: 3, pageSize: 10);
        var beyond = await GetAsync(task.Id, project.MemberId, page: 4, pageSize: 10);

        Assert.Equal(bodies, first.Items.Concat(second.Items).Concat(last.Items).Select(c => c.Body));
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
    public async Task A_new_comment_goes_at_the_end_and_the_pages_before_it_stay_the_same()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        for (var n = 1; n <= 4; n++)
            await AddAsync(task.Id, project.MemberId, $"Comment {n}");
        var firstBefore = await GetAsync(task.Id, project.MemberId, page: 1, pageSize: 2);

        var added = await AddAsync(task.Id, project.MemberId, "Comment 5");

        var firstAfter = await GetAsync(task.Id, project.MemberId, page: 1, pageSize: 2);
        var lastAfter = await GetAsync(task.Id, project.MemberId, page: 3, pageSize: 2);
        Assert.Equal(firstBefore.Items.Select(c => c.Id), firstAfter.Items.Select(c => c.Id));
        Assert.Equal(added.Id, Assert.Single(lastAfter.Items).Id);
        Assert.Equal(5, lastAfter.TotalCount);
    }

    [Fact]
    public async Task Comments_saved_at_the_same_moment_keep_one_fixed_order()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var lower = Guid.Parse("01a30000-0000-7000-8000-000000000001");
        var higher = Guid.Parse("01a30000-0000-7000-8000-000000000002");
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO task_comments ("Id", "TaskId", "AuthorId", "Body", "CreatedAt") VALUES
                    ({higher}, {task.Id}, {project.MemberId}, 'Second by id', '2026-12-05T10:00:00Z'),
                    ({lower}, {task.Id}, {project.MemberId}, 'First by id', '2026-12-05T10:00:00Z')
                """);

        var whole = await GetAsync(task.Id, project.MemberId);
        var first = await GetAsync(task.Id, project.MemberId, page: 1, pageSize: 1);
        var second = await GetAsync(task.Id, project.MemberId, page: 2, pageSize: 1);

        Assert.Equal(new[] { lower, higher }, whole.Items.Select(c => c.Id));
        Assert.Equal(lower, Assert.Single(first.Items).Id);
        Assert.Equal(higher, Assert.Single(second.Items).Id);
    }

    [Theory]
    [InlineData(ProjectRole.Reader)]
    [InlineData(ProjectRole.Writer)]
    public async Task Every_member_can_read_the_comments(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await AddAsync(task.Id, project.MemberId, "Hello team");
        var memberId = await AddMemberAsync(project, role);

        var page = await GetAsync(task.Id, memberId);

        Assert.Equal("Hello team", Assert.Single(page.Items).Body);
    }

    [Fact]
    public async Task The_comments_of_a_member_who_left_still_show_who_wrote_them()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);
        await AddAsync(task.Id, writerId, "Handing this over");
        await RemoveMemberAsync(project, writerId);

        var page = await GetAsync(task.Id, project.MemberId);

        Assert.Equal(writerId, Assert.Single(page.Items).Author.Id);
    }

    [Theory]
    [InlineData(0, 20, "Page must be 1 or more.")]
    [InlineData(1, 0, "Page size must be between 1 and 100.")]
    [InlineData(1, 101, "Page size must be between 1 and 100.")]
    public async Task A_page_or_page_size_out_of_range_is_refused(int page, int pageSize, string message)
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        var error = await Assert.ThrowsAsync<BadUserInputException>(() =>
            GetAsync(task.Id, project.MemberId, page, pageSize));

        Assert.Equal(message, error.Message);
    }

    [Fact]
    public async Task Someone_outside_the_project_gets_not_found()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await AddAsync(task.Id, project.MemberId, "Private note");
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(task.Id, outsiderId));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_member_who_was_removed_can_no_longer_read_the_comments()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);
        await AddAsync(task.Id, writerId, "My last comment");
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
    public async Task The_comments_of_a_deleted_subtask_come_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", parent.Id);
        await AddAsync(subtask.Id, project.MemberId, "Before it was deleted");
        await DeleteSubtaskAsync(subtask.Id, project.MemberId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(subtask.Id, project.MemberId));

        Assert.Equal($"Task '{subtask.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task The_comments_of_a_task_in_a_deleted_project_come_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await AddAsync(task.Id, project.MemberId, "Hello");
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => GetAsync(task.Id, project.MemberId));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task<Guid> AddMemberAsync(TestProject project, ProjectRole role)
    {
        await using var db = database.CreateDbContext();
        return await TestData.AddMemberAsync(db, project.ProjectId, role);
    }

    private async Task RemoveMemberAsync(TestProject project, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await db.projectMembers
            .Where(m => m.ProjectId == project.ProjectId && m.UserId == userId)
            .ExecuteDeleteAsync();
    }

    private async Task<TaskDto> CreateTaskAsync(TestProject project, string title, Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(project.BoardId, project.BacklogColumnId, title, null, null, null, null, parentId),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task<TaskCommentNode> AddAsync(Guid taskId, Guid userId, string body)
    {
        await using var db = database.CreateDbContext();
        return await new AddTaskCommentHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new AddTaskCommentInput(taskId, body), userId, CancellationToken.None);
    }

    private async Task DeleteSubtaskAsync(Guid taskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), userId, CancellationToken.None);
    }

    private Task<TaskCommentPage> GetAsync(Guid taskId, Guid userId, int page = 1, int pageSize = 20) =>
        new GetTaskCommentsHandler(database, new ProjectMembershipService(database))
            .HandleAsync(taskId, userId, page, pageSize, CancellationToken.None);
}
