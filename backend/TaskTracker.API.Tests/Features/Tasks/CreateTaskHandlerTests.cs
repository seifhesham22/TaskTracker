using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Projects.ArchiveProject;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Tasks;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Tasks;

[Collection(nameof(PostgresCollection))]
public class CreateTaskHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Creates_a_task_with_only_a_board_and_a_title()
    {
        var project = await GivenProjectAsync();

        var task = await CreateTaskAsync(TitleOnly(project.BoardId));

        Assert.NotEqual(Guid.Empty, task.Id);
        Assert.Equal(ColumnCategory.Backlog, task.Status);
        Assert.Equal(project.BacklogColumnId, task.ColumnId);
        Assert.Equal(1, task.Number);
        Assert.Equal($"{project.Key}-1", task.ReadableId);
    }

    [Fact]
    public async Task Trims_the_title()
    {
        var project = await GivenProjectAsync();

        var task = await CreateTaskAsync(TitleOnly(project.BoardId, "   Fix login   "));

        Assert.Equal("Fix login", task.Title);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Refuses_an_empty_title(string title)
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateTaskAsync(TitleOnly(project.BoardId, title)));

        Assert.Equal("Title cannot be empty or only spaces.", error.Message);
    }

    [Fact]
    public async Task Refuses_a_title_longer_than_200_characters()
    {
        var project = await GivenProjectAsync();
        var tooLong = new string('x', TaskItem.TitleMaxLength + 1);

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateTaskAsync(TitleOnly(project.BoardId, tooLong)));

        Assert.Equal("Title cannot be longer than 200 characters.", error.Message);
    }

    [Fact]
    public async Task Saves_and_returns_all_optional_fields()
    {
        var project = await GivenProjectAsync();
        var dueDate = new DateTimeOffset(2026, 11, 5, 0, 0, 0, TimeSpan.Zero);

        var task = await CreateTaskAsync(new CreateTaskInput(
            project.BoardId, null, "Full task", "Some details", project.MemberId, TaskPriority.High, dueDate));

        Assert.Equal("Some details", task.Description);
        Assert.Equal(project.MemberId, Assert.Single(task.AssigneeIds));
        Assert.Equal(TaskPriority.High, task.Priority);
        Assert.Equal(dueDate, task.DueDate);

        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().Include(t => t.Assignees).SingleAsync(t => t.Id == task.Id);
        Assert.Equal("Some details", saved.GetDescription());
        Assert.Equal(project.MemberId, Assert.Single(saved.Assignees).UserId);
        Assert.Equal(TaskPriority.High, saved.Priority);
        Assert.Equal(dueDate.UtcDateTime, saved.DueDate);
    }

    [Fact]
    public async Task Refuses_an_assignee_who_is_not_in_the_project()
    {
        var project = await GivenProjectAsync();
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() =>
            CreateTaskAsync(TitleOnly(project.BoardId) with { AssigneeId = outsiderId }));

        Assert.Equal(
            $"User '{outsiderId}' is not a member of project {project.Key}, so they can't be assigned to this task.",
            error.Message);
    }

    [Fact]
    public async Task Returns_not_found_for_a_board_that_does_not_exist()
    {
        var boardId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CreateTaskAsync(TitleOnly(boardId)));

        Assert.Equal($"Board '{boardId}' was not found.", error.Message);
    }

    [Fact]
    public async Task Gives_the_task_the_category_of_the_column_it_is_created_in()
    {
        var project = await GivenProjectAsync();

        var task = await CreateTaskAsync(TitleOnly(project.BoardId) with { ColumnId = project.InProgressColumnId });

        Assert.Equal(project.InProgressColumnId, task.ColumnId);
        Assert.Equal("In requirement state", task.ColumnName);
        Assert.Equal(ColumnCategory.InProgress, task.Status);
    }

    [Fact]
    public async Task Returns_not_found_for_a_column_of_another_board()
    {
        var project = await GivenProjectAsync();
        Guid otherColumnId;
        await using (var db = database.CreateDbContext())
            (_, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateTaskAsync(TitleOnly(project.BoardId) with { ColumnId = otherColumnId }));

        Assert.Equal($"Column '{otherColumnId}' was not found on board '{project.BoardId}'.", error.Message);
    }

    [Fact]
    public async Task Refuses_a_board_without_columns()
    {
        var project = await GivenProjectAsync();
        Guid emptyBoardId;
        await using (var db = database.CreateDbContext())
            emptyBoardId = await TestData.CreateEmptyBoardAsync(db, project.ProjectId);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => CreateTaskAsync(TitleOnly(emptyBoardId)));

        Assert.Equal("This board has no columns, so the task can't get a status.", error.Message);
    }

    [Fact]
    public async Task Numbers_tasks_separately_in_each_project()
    {
        var first = await GivenProjectAsync();
        var second = await GivenProjectAsync();

        var firstTask = await CreateTaskAsync(TitleOnly(first.BoardId));
        var secondTask = await CreateTaskAsync(TitleOnly(first.BoardId));
        var otherProjectTask = await CreateTaskAsync(TitleOnly(second.BoardId));

        Assert.Equal(1, firstTask.Number);
        Assert.Equal(2, secondTask.Number);
        Assert.Equal(1, otherProjectTask.Number);
    }

    [Fact]
    public async Task Tasks_created_at_the_same_moment_get_different_numbers()
    {
        var project = await GivenProjectAsync();

        var tasks = await Task.WhenAll(Enumerable.Range(1, 20)
            .Select(i => CreateTaskAsync(TitleOnly(project.BoardId, $"Task {i}"))));

        Assert.Equal(Enumerable.Range(1, 20), tasks.Select(t => t.Number).Order());
    }

    [Fact]
    public async Task Puts_new_tasks_at_the_bottom_of_the_column()
    {
        var project = await GivenProjectAsync();

        await CreateTaskAsync(TitleOnly(project.BoardId, "First"));
        await CreateTaskAsync(TitleOnly(project.BoardId, "Second"));

        await using var db = database.CreateDbContext();
        var titlesInOrder = await db.Set<TaskItem>()
            .Where(t => t.ColumnId == project.BacklogColumnId)
            .OrderBy(t => t.Position)
            .Select(t => t.Title)
            .ToListAsync();

        Assert.Equal(new[] { "First", "Second" }, titlesInOrder);
    }

    [Fact]
    public async Task Creates_a_subtask_under_a_parent_on_the_same_board()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(TitleOnly(project.BoardId, "Parent"));

        var child = await CreateTaskAsync(TitleOnly(project.BoardId, "Child") with { ParentTaskId = parent.Id });

        Assert.Null(parent.ParentTaskId);
        Assert.Equal(parent.Id, child.ParentTaskId);
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().SingleAsync(t => t.Id == child.Id);
        Assert.Equal(parent.Id, saved.ParentTaskId);
    }

    [Fact]
    public async Task Returns_not_found_for_a_parent_that_does_not_exist()
    {
        var project = await GivenProjectAsync();
        var parentId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateTaskAsync(TitleOnly(project.BoardId) with { ParentTaskId = parentId }));

        Assert.Equal($"Parent task '{parentId}' was not found.", error.Message);
    }

    [Fact]
    public async Task Creates_a_subtask_under_a_parent_on_another_board_of_the_same_project()
    {
        var project = await GivenProjectAsync();
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var parent = await CreateTaskAsync(TitleOnly(otherBoardId, "On another board"));

        var child = await CreateTaskAsync(TitleOnly(project.BoardId, "Child") with { ParentTaskId = parent.Id });

        Assert.Equal(parent.Id, child.ParentTaskId);
        Assert.Equal(project.BoardId, child.BoardId);
    }

    [Fact]
    public async Task Refuses_a_parent_in_another_project_and_creates_nothing()
    {
        var project = await GivenProjectAsync();
        var otherProject = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await TestData.AddMemberAsync(db, otherProject.ProjectId, ProjectRole.Writer, project.MemberId);
        var parent = await CreateTaskAsync(TitleOnly(otherProject.BoardId, "In another project"));

        var error = await Assert.ThrowsAsync<BadUserInputException>(() =>
            CreateTaskAsync(TitleOnly(project.BoardId, "Never saved") with { ParentTaskId = parent.Id }));

        Assert.Equal(
            $"Parent task '{parent.Id}' is in another project. A subtask must be in the same project as its parent.",
            error.Message);
        await using var check = database.CreateDbContext();
        Assert.False(await check.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task A_parent_in_a_project_the_user_is_not_in_is_not_found()
    {
        var project = await GivenProjectAsync();
        var hiddenProject = await GivenProjectAsync();
        var parent = await CreateTaskAsync(TitleOnly(hiddenProject.BoardId, "Hidden"));

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateTaskAsync(TitleOnly(project.BoardId, "Never saved") with { ParentTaskId = parent.Id }));

        Assert.Equal($"Parent task '{parent.Id}' was not found.", error.Message);
        await using var db = database.CreateDbContext();
        Assert.False(await db.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_of_the_board_gets_not_found_and_nothing_is_created()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateTaskAsAsync(TitleOnly(project.BoardId, "Never saved"), other.MemberId));

        Assert.Equal($"Board '{project.BoardId}' was not found.", error.Message);
        await using var db = database.CreateDbContext();
        Assert.False(await db.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task A_reader_cannot_create_tasks()
    {
        var project = await GivenProjectAsync();
        Guid readerId;
        await using (var db = database.CreateDbContext())
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() =>
            CreateTaskAsAsync(TitleOnly(project.BoardId, "Never saved"), readerId));

        Assert.Equal("Only writers and owners of the project can create tasks.", error.Message);
        await using var check = database.CreateDbContext();
        Assert.False(await check.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task A_writer_can_create_tasks()
    {
        var project = await GivenProjectAsync();
        Guid writerId;
        await using (var db = database.CreateDbContext())
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);

        var created = await CreateTaskAsAsync(TitleOnly(project.BoardId, "By a writer"), writerId);

        Assert.Equal("By a writer", created.Title);
    }

    [Fact]
    public async Task A_task_cannot_be_created_in_an_archived_project_even_with_an_invalid_title()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await TestData.ArchiveProjectAsync(db, project.ProjectId);

        var error = await Assert.ThrowsAsync<ProjectArchivedException>(() => CreateTaskAsync(TitleOnly(project.BoardId, "   ")));

        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.Message);
        await using var check = database.CreateDbContext();
        Assert.False(await check.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task A_task_sent_while_the_project_is_being_archived_is_not_created_and_takes_no_number()
    {
        var project = await GivenProjectAsync();
        await CreateTaskAsync(TitleOnly(project.BoardId, "Before"));
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM projects") && sql.Contains("LIMIT 2"),
            () => ArchiveAsync(project)));

        var error = await Assert.ThrowsAsync<ProjectArchivedException>(() =>
            CreateTaskAsAsync(db, TitleOnly(project.BoardId, "Never saved"), project.MemberId));

        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.Message);
        await using var check = database.CreateDbContext();
        Assert.Equal(new[] { "Before" }, await check.Set<TaskItem>()
            .Where(t => t.BoardId == project.BoardId)
            .Select(t => t.Title)
            .ToListAsync());
        Assert.Equal(1, await check.projects.Where(p => p.Id == project.ProjectId).Select(p => p.LastTaskNumber).SingleAsync());
    }

    [Fact]
    public async Task Returns_not_found_for_a_deleted_parent()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(TitleOnly(project.BoardId, "Deleted parent"));
        await using (var db = database.CreateDbContext())
            await db.Set<TaskItem>()
                .IgnoreQueryFilters()
                .Where(t => t.Id == parent.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateTaskAsync(TitleOnly(project.BoardId) with { ParentTaskId = parent.Id }));

        Assert.Equal($"Parent task '{parent.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_parent_deleted_while_the_subtask_is_created_comes_back_as_not_found_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        var root = await CreateTaskAsync(TitleOnly(project.BoardId, "Root"));
        var parent = await CreateTaskAsync(TitleOnly(project.BoardId, "Parent") with { ParentTaskId = root.Id });
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM tasks"),
            () => DeleteSubtaskAsync(parent.Id, project.MemberId)));

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateTaskAsAsync(db, TitleOnly(project.BoardId, "Child") with { ParentTaskId = parent.Id }, project.MemberId));

        Assert.Equal($"Parent task '{parent.Id}' was not found.", error.Message);
        await using var saved = database.CreateDbContext();
        Assert.False(await saved.Set<TaskItem>().IgnoreQueryFilters().AnyAsync(t => t.ParentTaskId == parent.Id));
    }

    [Fact]
    public async Task Saves_and_returns_the_start_date()
    {
        var project = await GivenProjectAsync();
        var start = new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.Zero);
        var due = new DateTimeOffset(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

        var task = await CreateTaskAsync(TitleOnly(project.BoardId) with { StartDate = start, DueDate = due });

        Assert.Equal(start, task.StartDate);
        Assert.Equal(due, task.DueDate);
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().SingleAsync(t => t.Id == task.Id);
        Assert.Equal(start.UtcDateTime, saved.StartDate);
        Assert.Equal(due.UtcDateTime, saved.DueDate);
    }

    [Fact]
    public async Task Saves_and_returns_the_day_written_not_the_time_or_offset_sent()
    {
        var project = await GivenProjectAsync();

        var task = await CreateTaskAsync(TitleOnly(project.BoardId) with
        {
            StartDate = new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.FromHours(7)),
            DueDate = new DateTimeOffset(2026, 11, 9, 21, 30, 0, TimeSpan.FromHours(-8))
        });

        var november2 = new DateTime(2026, 11, 2, 0, 0, 0, DateTimeKind.Utc);
        var november9 = new DateTime(2026, 11, 9, 0, 0, 0, DateTimeKind.Utc);
        Assert.Equal(new DateTimeOffset(november2), task.StartDate);
        Assert.Equal(TimeSpan.Zero, task.StartDate!.Value.Offset);
        Assert.Equal(new DateTimeOffset(november9), task.DueDate);
        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().SingleAsync(t => t.Id == task.Id);
        Assert.Equal(november2, saved.StartDate);
        Assert.Equal(november9, saved.DueDate);
    }

    [Fact]
    public async Task Accepts_a_start_date_without_a_due_date()
    {
        var project = await GivenProjectAsync();
        var start = new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.Zero);

        var task = await CreateTaskAsync(TitleOnly(project.BoardId) with { StartDate = start });

        Assert.Equal(start, task.StartDate);
        Assert.Null(task.DueDate);
    }

    [Fact]
    public async Task Refuses_a_due_date_before_the_start_date_and_creates_nothing()
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateTaskAsync(TitleOnly(project.BoardId, "Never saved") with
        {
            StartDate = new DateTimeOffset(2026, 11, 9, 0, 0, 0, TimeSpan.Zero),
            DueDate = new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.Zero)
        }));

        Assert.Equal("The due date cannot be before the start date.", error.Message);
        await using var db = database.CreateDbContext();
        Assert.False(await db.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task Saves_a_description_of_10000_characters()
    {
        var project = await GivenProjectAsync();
        var description = new string('x', TaskItem.DescriptionMaxLength);

        var task = await CreateTaskAsync(TitleOnly(project.BoardId) with { Description = description });

        Assert.Equal(description, task.Description);
        await using var db = database.CreateDbContext();
        Assert.Equal(description, (await db.Set<TaskItem>().SingleAsync(t => t.Id == task.Id)).GetDescription());
    }

    [Fact]
    public async Task Refuses_a_description_longer_than_10000_characters_and_creates_nothing()
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateTaskAsync(TitleOnly(project.BoardId, "Never saved") with
        {
            Description = new string('x', TaskItem.DescriptionMaxLength + 1)
        }));

        Assert.Equal("Description cannot be longer than 10000 characters.", error.Message);
        await using var db = database.CreateDbContext();
        Assert.False(await db.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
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

    private async Task<TaskDto> CreateTaskAsync(CreateTaskInput input)
    {
        await using var db = database.CreateDbContext();
        return await CreateTaskAsAsync(input, await TestData.OwnerOfBoardAsync(db, input.BoardId));
    }

    private async Task<TaskDto> CreateTaskAsAsync(CreateTaskInput input, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await CreateTaskAsAsync(db, input, userId);
    }

    private Task<TaskDto> CreateTaskAsAsync(ApplicationDbContext db, CreateTaskInput input, Guid userId) =>
        new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db))
            .HandleAsync(input, userId, CancellationToken.None);

    private async Task DeleteSubtaskAsync(Guid taskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), userId, CancellationToken.None);
    }

    private static CreateTaskInput TitleOnly(Guid boardId, string title = "A task") =>
        new(boardId, null, title, null, null, null, null);
}