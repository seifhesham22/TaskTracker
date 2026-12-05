using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Projects.GetProjectSummary;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Tasks;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.GetBacklog;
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

namespace TaskTracker.API.Tests.Features.Projects;

[Collection(nameof(PostgresCollection))]
public class GetProjectSummaryHandlerTests(PostgresFixture database)
{
    private static readonly ColumnCategory[] AllStatuses =
        [ColumnCategory.Backlog, ColumnCategory.ToDo, ColumnCategory.InProgress, ColumnCategory.Done, ColumnCategory.Cancelled];

    [Fact]
    public async Task Counts_every_task_by_the_status_of_its_column_with_its_share_of_the_total()
    {
        var project = await GivenProjectAsync();
        var toDo = await AddColumnAsync(project, ColumnCategory.ToDo);
        await CreateTaskAsync(project, "First idea");
        await CreateTaskAsync(project, "Second idea");
        await CreateTaskAsync(project, "Next up", toDo);
        await CreateTaskAsync(project, "Being built", project.InProgressColumnId);

        var summary = await SummaryAsync(project);

        Assert.Equal(project.ProjectId, summary.ProjectId);
        Assert.Equal(4, summary.TotalCount);
        Assert.Equal(0, summary.SubtaskCount);
        Assert.Equal(AllStatuses, summary.Statuses.Select(s => s.Status));
        Assert.Equal(new[] { 2, 1, 1, 0, 0 }, summary.Statuses.Select(s => s.Count));
        Assert.Equal(new[] { 50.0, 25.0, 25.0, 0, 0 }, summary.Statuses.Select(s => s.Percent));
    }

    [Fact]
    public async Task A_project_without_tasks_lists_every_status_with_zero()
    {
        var project = await GivenProjectAsync();

        var summary = await SummaryAsync(project);

        Assert.Equal(0, summary.TotalCount);
        Assert.Equal(0, summary.SubtaskCount);
        Assert.Equal(AllStatuses, summary.Statuses.Select(s => s.Status));
        Assert.All(summary.Statuses, s =>
        {
            Assert.Equal(0, s.Count);
            Assert.Equal(0, s.SubtaskCount);
            Assert.Equal(0, s.Percent);
        });
    }

    [Fact]
    public async Task Each_subtask_counts_once_by_its_own_status_and_its_parent_keeps_its_own()
    {
        var project = await GivenProjectAsync();
        var parent = await CreateTaskAsync(project, "Login page", project.InProgressColumnId);
        await CreateTaskAsync(project, "Login tests", parentId: parent.Id);
        await CreateTaskAsync(project, "Login form", project.DoneColumnId, parent.Id);

        var summary = await SummaryAsync(project);

        Assert.Equal(3, summary.TotalCount);
        Assert.Equal(2, summary.SubtaskCount);
        Assert.Equal((1, 1), CountOf(summary, ColumnCategory.Backlog));
        Assert.Equal((1, 0), CountOf(summary, ColumnCategory.InProgress));
        Assert.Equal((1, 1), CountOf(summary, ColumnCategory.Done));
    }

    [Fact]
    public async Task Columns_with_the_same_status_on_every_board_of_the_project_are_added_together()
    {
        var project = await GivenProjectAsync();
        var review = await AddColumnAsync(project, ColumnCategory.InProgress);
        Guid otherBoardId, otherToDo;
        await using (var db = database.CreateDbContext())
            (otherBoardId, otherToDo) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        await CreateTaskAsync(project, "Being built", project.InProgressColumnId);
        await CreateTaskAsync(project, "Being reviewed", review);
        await CreateTaskAsync(project, "Other board 1", otherToDo, boardId: otherBoardId);
        await CreateTaskAsync(project, "Other board 2", otherToDo, boardId: otherBoardId);

        var summary = await SummaryAsync(project);

        Assert.Equal(4, summary.TotalCount);
        Assert.Equal((2, 0), CountOf(summary, ColumnCategory.InProgress));
        Assert.Equal((2, 0), CountOf(summary, ColumnCategory.ToDo));
    }

    [Fact]
    public async Task Cancelled_tasks_are_counted_under_their_own_status()
    {
        var project = await GivenProjectAsync();
        var cancelled = await AddColumnAsync(project, ColumnCategory.Cancelled);
        await CreateTaskAsync(project, "Kept");
        await CreateTaskAsync(project, "Dropped", cancelled);

        var summary = await SummaryAsync(project);

        Assert.Equal(2, summary.TotalCount);
        Assert.Equal((1, 0), CountOf(summary, ColumnCategory.Cancelled));
        Assert.Equal(50.0, summary.Statuses.Single(s => s.Status == ColumnCategory.Cancelled).Percent);
    }

    [Fact]
    public async Task Deleted_tasks_tasks_on_deleted_boards_and_other_projects_are_not_counted()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();
        Guid deletedBoardId, deletedBoardColumn;
        await using (var db = database.CreateDbContext())
            (deletedBoardId, deletedBoardColumn) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var parent = await CreateTaskAsync(project, "Kept");
        var deletedSubtask = await CreateTaskAsync(project, "Deleted subtask", parentId: parent.Id);
        var deleted = await CreateTaskAsync(project, "Deleted");
        await CreateTaskAsync(project, "On a deleted board", deletedBoardColumn, boardId: deletedBoardId);
        await CreateTaskAsync(other, "Other project");
        await DeleteSubtaskAsync(project, deletedSubtask.Id);
        await using (var db = database.CreateDbContext())
        {
            await db.Set<TaskItem>().Where(t => t.Id == deleted.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.IsDeleted, true));
            await db.boards.Where(b => b.Id == deletedBoardId).ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));
        }

        var summary = await SummaryAsync(project);

        Assert.Equal(1, summary.TotalCount);
        Assert.Equal(0, summary.SubtaskCount);
        Assert.Equal((1, 0), CountOf(summary, ColumnCategory.Backlog));
        Assert.Equal(0, CountOf(summary, ColumnCategory.ToDo).Count);
    }

    [Fact]
    public async Task The_counts_match_the_backlog_and_the_boards_for_every_status_even_past_the_first_page()
    {
        var project = await GivenProjectAsync();
        var toDo = await AddColumnAsync(project, ColumnCategory.ToDo);
        var cancelled = await AddColumnAsync(project, ColumnCategory.Cancelled);
        Guid otherBoardId, otherToDo;
        await using (var db = database.CreateDbContext())
            (otherBoardId, otherToDo) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var columns = new[] { project.BacklogColumnId, toDo, project.InProgressColumnId, project.DoneColumnId, cancelled };
        var parent = await CreateTaskAsync(project, "Parent", project.InProgressColumnId);
        for (var i = 0; i < 20; i++)
            await CreateTaskAsync(project, $"Task {i}", columns[i % columns.Length], i % 4 == 0 ? parent.Id : null);
        for (var i = 0; i < 4; i++)
            await CreateTaskAsync(project, $"Other board {i}", otherToDo, i == 0 ? parent.Id : null, otherBoardId);

        var summary = await SummaryAsync(project);

        var firstBacklogPage = await BacklogAsync(project, null);
        Assert.Equal(25, summary.TotalCount);
        Assert.Equal(firstBacklogPage.TotalCount, summary.TotalCount);
        Assert.Equal(GetBacklogHandler.DefaultPageSize, firstBacklogPage.Items.Count);
        Assert.Equal(summary.TotalCount, summary.Statuses.Sum(s => s.Count));
        Assert.Equal(summary.SubtaskCount, summary.Statuses.Sum(s => s.SubtaskCount));
        Assert.Equal(6, summary.SubtaskCount);
        foreach (var status in summary.Statuses)
        {
            var category = status.Status;
            Assert.Equal((await BacklogAsync(project, t => t.Column.Category == category)).TotalCount, status.Count);
            Assert.Equal(
                (await BacklogAsync(project, t => t.Column.Category == category && t.ParentTaskId != null)).TotalCount,
                status.SubtaskCount);
            Assert.Equal(
                (await BoardTasksAsync(project, project.BoardId, category)).Count
                + (await BoardTasksAsync(project, otherBoardId, category)).Count,
                status.Count);
        }
    }

    [Fact]
    public async Task Shares_are_rounded_to_two_decimals()
    {
        var project = await GivenProjectAsync();
        await CreateTaskAsync(project, "Backlog");
        await CreateTaskAsync(project, "Building 1", project.InProgressColumnId);
        await CreateTaskAsync(project, "Building 2", project.InProgressColumnId);

        var summary = await SummaryAsync(project);

        Assert.Equal(33.33, summary.Statuses.Single(s => s.Status == ColumnCategory.Backlog).Percent);
        Assert.Equal(66.67, summary.Statuses.Single(s => s.Status == ColumnCategory.InProgress).Percent);
    }

    [Fact]
    public async Task A_move_shows_up_in_the_next_summary()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Moving along");
        Assert.Equal(1, CountOf(await SummaryAsync(project), ColumnCategory.Backlog).Count);

        await MoveAsync(project, task.Id, project.InProgressColumnId);
        var building = await SummaryAsync(project);
        Assert.Equal(0, CountOf(building, ColumnCategory.Backlog).Count);
        Assert.Equal(1, CountOf(building, ColumnCategory.InProgress).Count);

        await MoveAsync(project, task.Id, project.DoneColumnId);
        var done = await SummaryAsync(project);
        Assert.Equal(0, CountOf(done, ColumnCategory.InProgress).Count);
        Assert.Equal(1, CountOf(done, ColumnCategory.Done).Count);
        Assert.Equal(100.0, done.Statuses.Single(s => s.Status == ColumnCategory.Done).Percent);
    }

    [Fact]
    public async Task A_move_that_fails_while_saving_leaves_the_counts_as_they_were()
    {
        var project = await GivenProjectAsync();
        var task = await CreateTaskAsync(project, "Stuck");
        await CreateTaskAsync(project, "Other", project.InProgressColumnId);
        var before = await SummaryAsync(project);
        var trigger = $"fail_summary_move_{task.Id:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_summary_move() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while moving the task.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE UPDATE ON tasks
            FOR EACH ROW WHEN (NEW."Id" = '{task.Id}')
            EXECUTE FUNCTION fail_summary_move();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON tasks;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => MoveAsync(project, task.Id, project.DoneColumnId));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        var after = await SummaryAsync(project);
        Assert.Equal(before.TotalCount, after.TotalCount);
        Assert.Equal(before.Statuses, after.Statuses);
        Assert.Equal(0, CountOf(after, ColumnCategory.Done).Count);
    }

    [Theory]
    [InlineData(ProjectRole.Owner)]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Every_member_sees_the_same_summary(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var memberId = role == ProjectRole.Owner ? project.MemberId : await GivenMemberAsync(project, role);
        await CreateTaskAsync(project, "Backlog");
        await CreateTaskAsync(project, "Building", project.InProgressColumnId);

        var summary = await SummaryAsync(project, memberId);

        Assert.Equal(2, summary.TotalCount);
        Assert.Equal((await SummaryAsync(project)).Statuses, summary.Statuses);
    }

    [Fact]
    public async Task Someone_who_is_not_a_member_gets_not_found()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => SummaryAsync(project, other.MemberId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_removed_member_gets_not_found()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        await RemoveMemberAsync(project, writerId);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => SummaryAsync(project, writerId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
    }

    [Fact]
    public async Task An_unknown_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            new GetProjectSummaryHandler(database, new ProjectMembershipService(database))
                .HandleAsync(unknownId, project.MemberId, CancellationToken.None));

        Assert.Equal($"Project '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        await CreateTaskAsync(project, "Backlog");
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => SummaryAsync(project));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
    }

    private static (int Count, int SubtaskCount) CountOf(ProjectSummaryNode summary, ColumnCategory status)
    {
        var found = summary.Statuses.Single(s => s.Status == status);
        return (found.Count, found.SubtaskCount);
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
            Position = $"z{Guid.NewGuid():N}"
        };
        db.boardColumns.Add(column);
        await db.SaveChangesAsync();
        return column.Id;
    }

    private async Task<TaskDto> CreateTaskAsync(
        TestProject project, string title, Guid? columnId = null, Guid? parentId = null, Guid? boardId = null)
    {
        await using var db = database.CreateDbContext();
        return await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
            new CreateTaskInput(boardId ?? project.BoardId, columnId, title, null, null, null, null, parentId),
            project.MemberId,
            CancellationToken.None);
    }

    private async Task MoveAsync(TestProject project, Guid taskId, Guid columnId)
    {
        await using var db = database.CreateDbContext();
        await new MoveTaskHandler(
                db,
                new TaskLookupService(db, new ProjectMembershipService(database)),
                new TaskPositionService(db),
                new TaskCompletionGuard(db),
                new TaskBlockerGuard(db),
                new TaskNotifier(db))
            .HandleAsync(new MoveTaskInput(taskId, columnId), project.MemberId, CancellationToken.None);
    }

    private async Task DeleteSubtaskAsync(TestProject project, Guid taskId)
    {
        await using var db = database.CreateDbContext();
        await new DeleteSubtaskHandler(db, new TaskLookupService(db, new ProjectMembershipService(database)))
            .HandleAsync(new DeleteSubtaskInput(taskId), project.MemberId, CancellationToken.None);
    }

    private async Task RemoveMemberAsync(TestProject project, Guid memberId)
    {
        await using var db = database.CreateDbContext();
        await new RemoveProjectMemberHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new RemoveProjectMemberInput(project.ProjectId, memberId), project.MemberId, CancellationToken.None);
    }

    private Task<BacklogPage> BacklogAsync(TestProject project, Expression<Func<TaskItem, bool>>? where) =>
        new GetBacklogHandler(database, new ProjectMembershipService(database)).HandleAsync(
            project.ProjectId, project.MemberId, null, where, 1, GetBacklogHandler.DefaultPageSize, CancellationToken.None);

    private Task<IReadOnlyList<TaskNode>> BoardTasksAsync(TestProject project, Guid boardId, ColumnCategory status) =>
        new GetTasksHandler(database, new ProjectMembershipService(database))
            .HandleAsync(boardId, project.MemberId, null, t => t.Column.Category == status, CancellationToken.None);

    private Task<ProjectSummaryNode> SummaryAsync(TestProject project, Guid? userId = null) =>
        new GetProjectSummaryHandler(database, new ProjectMembershipService(database))
            .HandleAsync(project.ProjectId, userId ?? project.MemberId, CancellationToken.None);
}
