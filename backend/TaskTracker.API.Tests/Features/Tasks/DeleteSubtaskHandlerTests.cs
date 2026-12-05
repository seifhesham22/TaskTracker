using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Features.Tasks.MoveTask;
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
public class DeleteSubtaskHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Deletes_only_the_subtask_and_keeps_its_parent_and_the_other_subtasks()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var deleted = await CreateTaskAsync(project, "Deleted", parent.Id);
        var kept = await CreateTaskAsync(project, "Kept", parent.Id);

        await DeleteAsync(deleted.Id, project.MemberId);

        await using var db = database.CreateDbContext();
        var tasks = await db.Set<TaskItem>()
            .Where(t => t.ProjectId == project.ProjectId)
            .OrderBy(t => t.Number)
            .ToListAsync();
        Assert.Equal(new[] { parent.Id, kept.Id }, tasks.Select(t => t.Id));
        Assert.Equal("Parent", tasks[0].Title);
        Assert.Null(tasks[0].ParentTaskId);
        Assert.Equal(project.BacklogColumnId, tasks[0].ColumnId);
        Assert.Null(tasks[0].UpdatedAt);
        Assert.Equal(parent.Id, tasks[1].ParentTaskId);
    }

    [Fact]
    public async Task Marks_the_subtask_deleted_by_the_user_and_keeps_its_row_and_parent()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var writerId = await AddMemberAsync(project, ProjectRole.Writer);
        var before = DateTime.UtcNow;

        await DeleteAsync(subtask.Id, writerId);

        await using var db = database.CreateDbContext();
        var saved = await db.Set<TaskItem>().IgnoreQueryFilters().SingleAsync(t => t.Id == subtask.Id);
        Assert.True(saved.IsDeleted);
        Assert.InRange(saved.DeletedAt!.Value, before.AddSeconds(-5), DateTime.UtcNow.AddSeconds(5));
        Assert.Equal(writerId, saved.DeletedById);
        Assert.Equal(parent.Id, saved.ParentTaskId);
    }

    [Fact]
    public async Task Returns_the_id_of_the_deleted_subtask_and_its_parent()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);

        var payload = await DeleteAsync(subtask.Id, project.MemberId);

        Assert.Equal(subtask.Id, payload.DeletedTaskId);
        Assert.Equal(parent.Id, payload.ParentTask.Id);
        Assert.Equal(parent.ReadableId, payload.ParentTask.ReadableId);
        Assert.Equal("Parent", payload.ParentTask.Title);
    }

    [Fact]
    public async Task Refuses_a_task_that_is_not_a_subtask_and_deletes_nothing()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Not a subtask");

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => DeleteAsync(task.Id, project.MemberId));

        Assert.Equal($"{task.ReadableId} is not a subtask. Only subtasks can be deleted.", error.Message);
        Assert.Equal(new[] { task.Id }, await VisibleTaskIdsAsync(project));
    }

    [Fact]
    public async Task Refuses_a_subtask_with_a_subtask_of_its_own_and_deletes_nothing()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var child = await CreateTaskAsync(project, "Write tests", subtask.Id);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => DeleteAsync(subtask.Id, project.MemberId));

        Assert.Equal(
            $"{subtask.ReadableId} has a subtask of its own: {child.ReadableId} (Write tests). Delete it first.",
            error.Message);
        Assert.Equal(new[] { parent.Id, subtask.Id, child.Id }, await VisibleTaskIdsAsync(project));
    }

    [Fact]
    public async Task Names_every_subtask_of_its_own_and_only_those()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var first = await CreateTaskAsync(project, "First", subtask.Id);
        var gone = await CreateTaskAsync(project, "Already deleted", subtask.Id);
        var third = await CreateTaskAsync(project, "Third", subtask.Id);
        await DeleteAsync(gone.Id, project.MemberId);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => DeleteAsync(subtask.Id, project.MemberId));

        Assert.Equal(
            $"{subtask.ReadableId} has 2 subtasks of its own: {first.ReadableId} (First), {third.ReadableId} (Third). Delete them first.",
            error.Message);
    }

    [Fact]
    public async Task A_subtask_can_be_deleted_once_its_own_subtasks_are_deleted()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var child = await CreateTaskAsync(project, "Child", subtask.Id);

        var childPayload = await DeleteAsync(child.Id, project.MemberId);
        var payload = await DeleteAsync(subtask.Id, project.MemberId);

        Assert.Equal(subtask.Id, childPayload.ParentTask.Id);
        Assert.Equal(parent.Id, payload.ParentTask.Id);
        Assert.Equal(new[] { parent.Id }, await VisibleTaskIdsAsync(project));
    }

    [Fact]
    public async Task Deleting_the_last_open_subtask_lets_the_parent_be_completed()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var done = await CreateTaskAsync(project, "Done", parent.Id);
        var open = await CreateTaskAsync(project, "Not needed anymore", parent.Id);
        await MoveAsync(done.Id, project.DoneColumnId);
        await Assert.ThrowsAsync<IncompleteSubtasksException>(() => MoveAsync(parent.Id, project.DoneColumnId));

        await DeleteAsync(open.Id, project.MemberId);
        var completed = await MoveAsync(parent.Id, project.DoneColumnId);

        Assert.Equal(project.DoneColumnId, completed.ColumnId);
    }

    [Fact]
    public async Task A_deleted_subtask_no_longer_blocks_and_its_dependencies_stay_saved_but_hidden()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var waiting = await CreateTaskAsync(project, "Waiting");
        await BlockAsync(subtask.Id, waiting.Id);
        await Assert.ThrowsAsync<BlockedTaskException>(() => MoveAsync(waiting.Id, project.InProgressColumnId));

        await DeleteAsync(subtask.Id, project.MemberId);
        var started = await MoveAsync(waiting.Id, project.InProgressColumnId);

        Assert.Equal(project.InProgressColumnId, started.ColumnId);
        await using var db = database.CreateDbContext();
        Assert.False(await db.taskDependencies.AnyAsync(d => d.BlockedTaskId == waiting.Id));
        Assert.True(await db.taskDependencies.IgnoreQueryFilters()
            .AnyAsync(d => d.BlockingTaskId == subtask.Id && d.BlockedTaskId == waiting.Id));
    }

    [Fact]
    public async Task A_deleted_subtask_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        await DeleteAsync(subtask.Id, project.MemberId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => DeleteAsync(subtask.Id, project.MemberId));

        Assert.Equal($"Task '{subtask.Id}' was not found.", error.Message);
    }

    [Fact]
    public async Task An_unknown_task_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => DeleteAsync(unknownId, project.MemberId));

        Assert.Equal($"Task '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_reader_cannot_delete_subtasks()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var readerId = await AddMemberAsync(project, ProjectRole.Reader);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => DeleteAsync(subtask.Id, readerId));

        Assert.Equal("Only writers and owners of the project can delete subtasks.", error.Message);
        Assert.Equal(new[] { parent.Id, subtask.Id }, await VisibleTaskIdsAsync(project));
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_nothing_is_deleted()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => DeleteAsync(subtask.Id, outsiderId));

        Assert.Equal($"Task '{subtask.Id}' was not found.", error.Message);
        Assert.Equal(new[] { parent.Id, subtask.Id }, await VisibleTaskIdsAsync(project));
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Owner)]
    public async Task Writers_and_owners_can_delete_subtasks(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        var memberId = role == ProjectRole.Owner ? project.MemberId : await AddMemberAsync(project, role);

        await DeleteAsync(subtask.Id, memberId);

        Assert.Equal(new[] { parent.Id }, await VisibleTaskIdsAsync(project));
    }

    [Fact]
    public async Task A_subtask_added_while_the_delete_runs_stops_the_delete()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Parent");
        var subtask = await CreateTaskAsync(project, "Subtask", parent.Id);
        TaskDto? added = null;
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("\"ParentTaskId\" = @"),
            async () => added = await CreateTaskAsync(project, "Added meanwhile", subtask.Id)));

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => DeleteAsync(db, subtask.Id, project.MemberId));

        Assert.NotNull(added);
        Assert.Equal(
            $"{subtask.ReadableId} has a subtask of its own: {added.ReadableId} (Added meanwhile). Delete it first.",
            error.Message);
        Assert.Equal(new[] { parent.Id, subtask.Id, added.Id }, await VisibleTaskIdsAsync(project));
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

    private async Task<TaskDto> CreateTaskAsync(TestProject project, string title, Guid? parentId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(project.BoardId, null, title, null, null, null, null, parentId),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task<DeleteSubtaskPayload> DeleteAsync(Guid taskId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await DeleteAsync(db, taskId, userId);
    }

    private Task<DeleteSubtaskPayload> DeleteAsync(ApplicationDbContext db, Guid taskId, Guid userId) =>
        new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), userId, CancellationToken.None);

    private async Task<TaskNode> MoveAsync(Guid taskId, Guid columnId)
    {
        await using var db = database.CreateDbContext();
        var ownerId = await TestData.OwnerOfTaskAsync(db, taskId);
        return await new MoveTaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)), new TaskPositionService(db), new TaskCompletionGuard(db), new TaskBlockerGuard(db), new TaskNotifier(db))
            .HandleAsync(new MoveTaskInput(taskId, columnId), ownerId, CancellationToken.None);
    }

    private async Task BlockAsync(Guid blockingTaskId, Guid blockedTaskId)
    {
        await using var db = database.CreateDbContext();
        db.taskDependencies.Add(new TaskDependency(blockingTaskId, blockedTaskId));
        await db.SaveChangesAsync();
    }

    private async Task<Guid[]> VisibleTaskIdsAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.Set<TaskItem>()
            .Where(t => t.ProjectId == project.ProjectId)
            .OrderBy(t => t.Number)
            .Select(t => t.Id)
            .ToArrayAsync();
    }
}
