using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Projects.ArchiveProject;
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
public class AddTaskCommentHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Saves_the_comment_with_its_author_and_the_server_time_and_returns_it()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var before = DateTime.UtcNow;

        var comment = await AddAsync(task.Id, project.MemberId, "  Can we use the new logo here?  ");

        Assert.Equal(task.Id, comment.TaskId);
        Assert.Equal("Can we use the new logo here?", comment.Body);
        Assert.Equal(project.MemberId, comment.Author.Id);
        Assert.Equal(await EmailOfAsync(project.MemberId), comment.Author.Email);
        Assert.InRange(comment.CreatedAt, before.AddSeconds(-5), DateTime.UtcNow.AddSeconds(5));
        var saved = Assert.Single(await SavedCommentsAsync(project));
        Assert.Equal(comment.Id, saved.Id);
        Assert.Equal(task.Id, saved.TaskId);
        Assert.Equal(project.MemberId, saved.AuthorId);
        Assert.Equal("Can we use the new logo here?", saved.Body);
        Assert.Equal(saved.CreatedAt, comment.CreatedAt);
    }

    [Fact]
    public async Task Line_breaks_inside_the_comment_are_kept()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        var comment = await AddAsync(task.Id, project.MemberId, "Steps:\n1. Open the page\n2. Click login");

        Assert.Equal("Steps:\n1. Open the page\n2. Click login", comment.Body);
        Assert.Equal(comment.Body, Assert.Single(await SavedCommentsAsync(project)).Body);
    }

    [Fact]
    public async Task Posting_a_comment_does_not_change_the_task()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var before = await SavedTaskAsync(task.Id);

        await AddAsync(task.Id, project.MemberId, "First thoughts");

        var after = await SavedTaskAsync(task.Id);
        Assert.Equal(before.Title, after.Title);
        Assert.Equal(before.ColumnId, after.ColumnId);
        Assert.Equal(before.Rank, after.Rank);
        Assert.Equal(before.UpdatedAt, after.UpdatedAt);
    }

    [Fact]
    public async Task A_subtask_can_be_commented_on_like_any_task()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", parent.Id);

        var comment = await AddAsync(subtask.Id, project.MemberId, "Covers the error states too");

        Assert.Equal(subtask.Id, comment.TaskId);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\n\t \r\n")]
    public async Task An_empty_comment_or_one_with_only_spaces_is_refused_and_nothing_is_saved(string body)
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        var error = await Assert.ThrowsAsync<DomainException>(() => AddAsync(task.Id, project.MemberId, body));

        Assert.Equal("Comment cannot be empty or only spaces.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task A_comment_longer_than_10000_characters_is_refused_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");

        var error = await Assert.ThrowsAsync<DomainException>(() =>
            AddAsync(task.Id, project.MemberId, new string('x', TaskComment.BodyMaxLength + 1)));

        Assert.Equal("Comment cannot be longer than 10000 characters.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task A_writer_can_comment()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);

        var comment = await AddAsync(task.Id, writerId, "On it");

        Assert.Equal(writerId, comment.Author.Id);
        Assert.Equal(writerId, Assert.Single(await SavedCommentsAsync(project)).AuthorId);
    }

    [Fact]
    public async Task A_reader_cannot_comment_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var readerId = await AddMemberAsync(project, ProjectRole.Reader);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => AddAsync(task.Id, readerId, "Me too"));

        Assert.Equal("Only writers and owners of the project can comment on tasks.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task Someone_outside_the_project_gets_not_found_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(task.Id, outsiderId, "Hello"));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task An_unknown_task_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(unknownId, project.MemberId, "Hello"));

        Assert.Equal($"Task '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_subtask_comes_back_as_not_found_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Login page");
        var subtask = await CreateTaskAsync(project, "Login tests", parent.Id);
        await DeleteSubtaskAsync(subtask.Id, project.MemberId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(subtask.Id, project.MemberId, "Hello"));

        Assert.Equal($"Task '{subtask.Id}' was not found.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task A_task_of_a_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => AddAsync(task.Id, project.MemberId, "Hello"));

        Assert.Equal($"Task '{task.Id}' was not found.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task A_task_of_an_archived_project_cannot_get_comments()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await ArchiveAsync(project);

        var error = await Assert.ThrowsAsync<ProjectArchivedException>(() => AddAsync(task.Id, project.MemberId, "Hello"));

        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task A_comment_sent_while_the_project_is_being_archived_is_not_saved()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM tasks"),
            () => ArchiveAsync(project)));

        var error = await Assert.ThrowsAsync<ProjectArchivedException>(() =>
            new AddTaskCommentHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
                .HandleAsync(new AddTaskCommentInput(task.Id, "Hello"), project.MemberId, CancellationToken.None));

        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.Message);
        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task A_failure_while_saving_saves_nothing()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var trigger = $"fail_comment_{task.Id:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_task_comment() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while saving the comment.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE INSERT ON task_comments
            FOR EACH ROW WHEN (NEW."TaskId" = '{task.Id}')
            EXECUTE FUNCTION fail_task_comment();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON task_comments;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => AddAsync(task.Id, project.MemberId, "Hello"));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        Assert.Empty(await SavedCommentsAsync(project));
    }

    [Fact]
    public async Task Comments_posted_at_the_same_time_are_all_saved()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Login page");
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);

        await Task.WhenAll(
            AddAsync(task.Id, project.MemberId, "From the owner"),
            AddAsync(task.Id, writerId, "From the writer"),
            AddAsync(task.Id, project.MemberId, "Owner again"));

        Assert.Equal(
            new[] { "From the owner", "From the writer", "Owner again" }.Order(),
            (await SavedCommentsAsync(project)).Select(c => c.Body).Order());
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task ArchiveAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        await new ArchiveProjectHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new ArchiveProjectInput(project.ProjectId), project.MemberId, CancellationToken.None);
    }

    private async Task<Guid> AddMemberAsync(TestProject project, ProjectRole role)
    {
        await using var db = database.CreateDbContext();
        return await TestData.AddMemberAsync(db, project.ProjectId, role);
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

    private async Task<string> EmailOfAsync(Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await db.Users.Where(u => u.Id == userId).Select(u => u.Email!).SingleAsync();
    }

    private async Task<TaskItem> SavedTaskAsync(Guid taskId)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>().AsNoTracking().SingleAsync(t => t.Id == taskId);
    }

    private async Task<List<TaskComment>> SavedCommentsAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.taskComments.IgnoreQueryFilters().AsNoTracking()
            .Where(c => c.Task.ProjectId == project.ProjectId)
            .ToListAsync();
    }
}
