using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using HotChocolate.Execution;
using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Shared.Auth;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Api;

[Collection(nameof(PostgresCollection))]
public class GraphQLApiTests(PostgresFixture database) : IDisposable
{
    private const string FrontendOrigin = "http://localhost:5173";

    private const string ValidPassword = "Valid@Pass123";

    private const int CostLimit = 1000;

    private const string WebBoardQuery = """
        query GetBoardWithTasks($boardId: UUID!, $search: String, $where: TaskFilterInput) {
          board(id: $boardId) {
            id projectId name
            columns { id name category position }
          }
          tasks(boardId: $boardId, search: $search, where: $where) {
            id readableId number boardId title description status columnId position priority startDate dueDate parentTaskId
            column { id name category }
            assignees { id userName }
            blocks { id readableId title status }
            blockedBy { id readableId title status }
          }
        }
        """;

    private const string WebBacklogQuery = """
        query Backlog($projectId: UUID!, $search: String, $where: BacklogFilterInput, $page: Int!, $pageSize: Int!) {
          backlog(projectId: $projectId, search: $search, where: $where, page: $page, pageSize: $pageSize) {
            items {
              id readableId number boardId title description priority status
              column { id name category }
              assignees { id userName }
              blocks { readableId }
              blockedBy { readableId }
              position parentTaskId
            }
            totalCount page pageSize totalPages hasNextPage hasPreviousPage
          }
        }
        """;

    private const string MobileBacklogQuery = """
        query ProjectBacklog($projectId: UUID!, $search: String, $where: BacklogFilterInput, $page: Int!, $pageSize: Int!) {
          backlog(projectId: $projectId, search: $search, where: $where, page: $page, pageSize: $pageSize) {
            items {
              id readableId title status priority storyPoints boardId
              column { name }
            }
            totalCount page pageSize totalPages hasNextPage
          }
        }
        """;

    private readonly WebApplicationFactory<Program> _factory = TestApp.Create(database.ConnectionString);

    private string? _token;

    private string Token => _token ??= _factory.Services.GetRequiredService<IAccessTokenService>()
        .Create(Guid.CreateVersion7(), "tester@test.local").Token;

    public void Dispose() => _factory.Dispose();

    [Fact]
    public async Task CreateTask_returns_the_new_task()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "From the API" }) { readableId status } }
            """);

        var task = json.GetProperty("data").GetProperty("createTask");
        Assert.Equal($"{project.Key}-1", task.GetProperty("readableId").GetString());
        Assert.Equal("BACKLOG", task.GetProperty("status").GetString());
    }

    [Fact]
    public async Task A_missing_title_is_refused_by_the_schema()
    {
        var json = await PostGraphQLAsync($$"""
            mutation { createTask(input: { boardId: "{{Guid.NewGuid()}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("`title` is a required field and cannot be null.", error.GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task An_empty_title_comes_back_with_the_BAD_USER_INPUT_code(string title)
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "{{title}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Title cannot be empty or only spaces.", error.GetProperty("message").GetString());

        await using var check = database.CreateDbContext();
        Assert.False(await check.Set<TaskItem>().AnyAsync(t => t.BoardId == project.BoardId));
    }

    [Fact]
    public async Task A_missing_board_id_is_refused_by_the_schema()
    {
        var json = await PostGraphQLAsync("""
            mutation { createTask(input: { title: "No board" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("`boardId` is a required field and cannot be null.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task An_unknown_board_comes_back_with_the_NOT_FOUND_code()
    {
        var boardId = Guid.NewGuid();

        var json = await PostGraphQLAsync($$"""
            mutation { createTask(input: { boardId: "{{boardId}}", title: "Lost" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Board '{boardId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task CreateTask_saves_the_task_only_on_the_requested_board()
    {
        TestProject project;
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        }

        var created = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Board A task" }) { id title } }
            """);
        var task = created.GetProperty("data").GetProperty("createTask");
        var taskId = task.GetProperty("id").GetString();
        Assert.Equal("Board A task", task.GetProperty("title").GetString());

        var onRequestedBoard = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { id } }
            """);
        var listedTask = Assert.Single(onRequestedBoard.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal(taskId, listedTask.GetProperty("id").GetString());

        var onOtherBoard = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{otherBoardId}}") { id } }
            """);
        Assert.Empty(onOtherBoard.GetProperty("data").GetProperty("tasks").EnumerateArray());

        await using var check = database.CreateDbContext();
        var saved = await check.Set<TaskItem>().SingleAsync(t => t.Id == Guid.Parse(taskId!));
        Assert.Equal(project.BoardId, saved.BoardId);
    }

    [Fact]
    public async Task Tasks_returns_each_task_with_its_column_and_assignees()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Assigned", assigneeId: "{{project.MemberId}}" }) { id } }
            """);
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Nobody" }) { id } }
            """);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { readableId title column { name category } assignees { id userName } } }
            """);

        var tasks = json.GetProperty("data").GetProperty("tasks").EnumerateArray().ToList();
        Assert.Equal(2, tasks.Count);

        var assigned = tasks[0];
        Assert.Equal($"{project.Key}-1", assigned.GetProperty("readableId").GetString());
        Assert.Equal("Backlog", assigned.GetProperty("column").GetProperty("name").GetString());
        Assert.Equal("BACKLOG", assigned.GetProperty("column").GetProperty("category").GetString());
        var assignee = Assert.Single(assigned.GetProperty("assignees").EnumerateArray());
        Assert.Equal(project.MemberId.ToString(), assignee.GetProperty("id").GetString());
        Assert.False(string.IsNullOrEmpty(assignee.GetProperty("userName").GetString()));

        Assert.Equal("Nobody", tasks[1].GetProperty("title").GetString());
        Assert.Empty(tasks[1].GetProperty("assignees").EnumerateArray());
    }

    [Fact]
    public async Task Tasks_of_an_unknown_board_come_back_with_the_NOT_FOUND_code()
    {
        var boardId = Guid.NewGuid();

        var json = await PostGraphQLAsync($$"""
            query { tasks(boardId: "{{boardId}}") { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Board '{boardId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Projects_returns_the_projects_of_the_user_with_their_role_and_members()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { projects(userId: "{{project.MemberId}}") { id key role projectMembers { userId userName role } } }
            """);

        var result = Assert.Single(json.GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(project.ProjectId.ToString(), result.GetProperty("id").GetString());
        Assert.Equal(project.Key, result.GetProperty("key").GetString());
        Assert.Equal("OWNER", result.GetProperty("role").GetString());

        var member = Assert.Single(result.GetProperty("projectMembers").EnumerateArray());
        Assert.Equal(project.MemberId.ToString(), member.GetProperty("userId").GetString());
        Assert.False(string.IsNullOrEmpty(member.GetProperty("userName").GetString()));
        Assert.Equal("OWNER", member.GetProperty("role").GetString());
    }

    [Fact]
    public async Task Projects_returns_the_boards_of_a_project_in_board_order_without_deleted_boards()
    {
        TestProject project;
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
            var deletedBoardId = await TestData.CreateEmptyBoardAsync(db, project.ProjectId);
            await db.boards
                .Where(b => b.Id == deletedBoardId)
                .ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));
        }

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { projects(userId: "{{project.MemberId}}") { boards { id name } } }
            """);

        var boards = Assert.Single(json.GetProperty("data").GetProperty("projects").EnumerateArray())
            .GetProperty("boards").EnumerateArray().ToList();
        Assert.Equal(new[] { project.BoardId.ToString(), otherBoardId.ToString() }, boards.Select(b => b.GetProperty("id").GetString()));
        Assert.Equal(new[] { "Board", "Other board" }, boards.Select(b => b.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task Projects_gives_each_project_only_its_own_boards()
    {
        TestProject first, second;
        await using (var db = database.CreateDbContext())
        {
            first = await TestData.CreateProjectAsync(db);
            second = await TestData.CreateProjectAsync(db);
            db.Add(new TaskTracker.API.Domain.Entities.ProjectMember
            {
                ProjectId = second.ProjectId,
                UserId = first.MemberId,
                ProjectRole = TaskTracker.API.Domain.Enums.ProjectRole.Reader,
                JoinedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        var json = await PostGraphQLAsMemberAsync(first, $$"""
            query { projects(userId: "{{first.MemberId}}") { id boards { id } } }
            """);

        var projects = json.GetProperty("data").GetProperty("projects").EnumerateArray().ToList();
        Assert.Equal(2, projects.Count);
        foreach (var (projectId, boardId) in new[] { (first.ProjectId, first.BoardId), (second.ProjectId, second.BoardId) })
        {
            var project = projects.Single(p => p.GetProperty("id").GetString() == projectId.ToString());
            Assert.Equal(boardId.ToString(), Assert.Single(project.GetProperty("boards").EnumerateArray()).GetProperty("id").GetString());
        }
    }

    [Fact]
    public async Task Projects_of_another_user_come_back_with_AUTH_NOT_AUTHORIZED()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsync($$"""
            query { projects(userId: "{{project.MemberId}}") { id projectMembers { userName } } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("You can only list your own projects.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
    }

    [Fact]
    public async Task Projects_without_a_user_id_lists_the_projects_of_the_logged_in_user()
    {
        TestProject mine;
        await using (var db = database.CreateDbContext())
        {
            mine = await TestData.CreateProjectAsync(db);
            await TestData.CreateProjectAsync(db);
        }

        var json = await PostGraphQLAsMemberAsync(mine, "query { projects { id role } }");

        var listed = Assert.Single(json.GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(mine.ProjectId.ToString(), listed.GetProperty("id").GetString());
        Assert.Equal("OWNER", listed.GetProperty("role").GetString());
    }

    [Fact]
    public async Task The_ids_from_projects_open_the_project_and_each_of_its_boards()
    {
        TestProject project;
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        }

        var json = await PostGraphQLAsMemberAsync(project, "query { projects { id key boards { id } } }");

        var listed = Assert.Single(json.GetProperty("data").GetProperty("projects").EnumerateArray());
        var projectId = listed.GetProperty("id").GetString();
        Assert.Equal(project.ProjectId.ToString(), projectId);
        Assert.Equal(project.Key, listed.GetProperty("key").GetString());
        var boardIds = listed.GetProperty("boards").EnumerateArray().Select(b => b.GetProperty("id").GetString()!).ToArray();
        Assert.Equal(new[] { project.BoardId.ToString(), otherBoardId.ToString() }.Order(), boardIds.Order());

        var workspace = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{projectId}}") { totalCount } workload(projectId: "{{projectId}}") { averageOpenTasks } }
            """);
        Assert.False(workspace.TryGetProperty("errors", out var errors), errors.ToString());

        foreach (var boardId in boardIds)
        {
            var board = await PostGraphQLAsMemberAsync(project, $$"""
                query { board(id: "{{boardId}}") { id projectId } tasks(boardId: "{{boardId}}") { id } }
                """);
            Assert.False(board.TryGetProperty("errors", out var boardErrors), boardErrors.ToString());
            Assert.Equal(boardId, board.GetProperty("data").GetProperty("board").GetProperty("id").GetString());
            Assert.Equal(projectId, board.GetProperty("data").GetProperty("board").GetProperty("projectId").GetString());
        }
    }

    [Fact]
    public async Task Board_returns_its_columns_in_board_order()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var columns = await GetBoardColumnsAsync(project.BoardId);

        Assert.Equal(new[] { "Backlog", "In requirement state", "Done" }, columns.Select(c => c.GetProperty("name").GetString()));
        Assert.Equal(new[] { "BACKLOG", "IN_PROGRESS", "DONE" }, columns.Select(c => c.GetProperty("category").GetString()));
        Assert.Equal(project.BacklogColumnId.ToString(), columns[0].GetProperty("id").GetString());
    }

    [Fact]
    public async Task Board_columns_follow_a_change_of_position()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            await db.boardColumns
                .Where(c => c.Id == project.BacklogColumnId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.Position, "z"));
        }

        var columns = await GetBoardColumnsAsync(project.BoardId);

        Assert.Equal(new[] { "In requirement state", "Done", "Backlog" }, columns.Select(c => c.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task A_board_without_columns_has_an_empty_list_of_columns()
    {
        Guid emptyBoardId;
        await using (var db = database.CreateDbContext())
        {
            var project = await TestData.CreateProjectAsync(db);
            emptyBoardId = await TestData.CreateEmptyBoardAsync(db, project.ProjectId);
        }

        Assert.Empty(await GetBoardColumnsAsync(emptyBoardId));
    }

    [Fact]
    public async Task Board_of_an_unknown_id_comes_back_with_the_NOT_FOUND_code()
    {
        var boardId = Guid.NewGuid();

        var json = await PostGraphQLAsync($$"""
            query { board(id: "{{boardId}}") { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Board '{boardId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task A_subtask_created_through_the_API_shows_its_parent_in_the_tasks_query()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var parentJson = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Parent" }) { id parentTaskId } }
            """);
        var parent = parentJson.GetProperty("data").GetProperty("createTask");
        var parentId = parent.GetProperty("id").GetString();
        Assert.Equal(JsonValueKind.Null, parent.GetProperty("parentTaskId").ValueKind);

        var childJson = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Child", parentTaskId: "{{parentId}}" }) { parentTaskId } }
            """);
        Assert.Equal(parentId, childJson.GetProperty("data").GetProperty("createTask").GetProperty("parentTaskId").GetString());

        var tasksJson = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { title parentTaskId } }
            """);
        var tasks = tasksJson.GetProperty("data").GetProperty("tasks").EnumerateArray().ToList();
        Assert.Equal(JsonValueKind.Null, tasks.Single(t => t.GetProperty("title").GetString() == "Parent").GetProperty("parentTaskId").ValueKind);
        Assert.Equal(parentId, tasks.Single(t => t.GetProperty("title").GetString() == "Child").GetProperty("parentTaskId").GetString());
    }

    [Fact]
    public async Task A_subtask_with_a_parent_in_another_project_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project, otherProject;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            otherProject = await TestData.CreateProjectAsync(db);
            await TestData.AddMemberAsync(db, otherProject.ProjectId, ProjectRole.Writer, project.MemberId);
        }
        var (parentId, _) = await CreateTaskThroughTheApiAsync(otherProject.BoardId, "Parent elsewhere");

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Child", parentTaskId: "{{parentId}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            $"Parent task '{parentId}' is in another project. A subtask must be in the same project as its parent.",
            error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task A_subtask_with_a_parent_in_a_project_the_user_is_not_in_comes_back_with_NOT_FOUND()
    {
        TestProject project, hiddenProject;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            hiddenProject = await TestData.CreateProjectAsync(db);
        }
        var (parentId, _) = await CreateTaskThroughTheApiAsync(hiddenProject.BoardId, "Hidden parent");

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Child", parentTaskId: "{{parentId}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Parent task '{parentId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task MoveTask_refuses_to_complete_a_parent_with_open_subtasks_until_they_are_done()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (parentId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Parent");
        var (firstId, firstReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "First", parentId);
        var (secondId, secondReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Second", parentId);
        var completeParent = $$"""
            mutation { moveTask(input: { taskId: "{{parentId}}", columnId: "{{project.DoneColumnId}}" }) { status } }
            """;

        var refused = await PostGraphQLAsMemberAsync(project, completeParent);

        var error = Assert.Single(refused.GetProperty("errors").EnumerateArray());
        var extensions = error.GetProperty("extensions");
        Assert.Equal("BAD_USER_INPUT", extensions.GetProperty("code").GetString());
        Assert.Equal(
            new[] { firstReadableId, secondReadableId },
            extensions.GetProperty("incompleteSubtasks").EnumerateArray().Select(s => s.GetProperty("readableId").GetString()));

        foreach (var subtaskId in new[] { firstId, secondId })
            await PostGraphQLAsMemberAsync(project, $$"""
                mutation { moveTask(input: { taskId: "{{subtaskId}}", columnId: "{{project.DoneColumnId}}" }) { id } }
                """);

        var accepted = await PostGraphQLAsMemberAsync(project, completeParent);

        Assert.Equal("DONE", accepted.GetProperty("data").GetProperty("moveTask").GetProperty("status").GetString());
    }

    [Fact]
    public async Task A_subtask_with_an_unknown_parent_comes_back_with_the_NOT_FOUND_code()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var parentId = Guid.NewGuid();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Child", parentTaskId: "{{parentId}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Parent task '{parentId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task DeleteSubtask_removes_only_the_subtask_from_every_list_and_returns_its_parent()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (parentId, parentReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Parent");
        var (deletedId, deletedReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Deleted", parentId);
        var (keptId, keptReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Kept", parentId);
        var (waitingId, waitingReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Waiting");
        await AddTaskDependencyAsync(project, deletedId, waitingId);
        await AddTaskDependencyAsync(project, keptId, deletedId);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { deleteSubtask(input: { taskId: "{{deletedId}}" }) { deletedTaskId parentTask { id readableId title parentTaskId } } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var payload = json.GetProperty("data").GetProperty("deleteSubtask");
        Assert.Equal(deletedId, payload.GetProperty("deletedTaskId").GetString());
        var parent = payload.GetProperty("parentTask");
        Assert.Equal(parentId, parent.GetProperty("id").GetString());
        Assert.Equal(parentReadableId, parent.GetProperty("readableId").GetString());
        Assert.Equal("Parent", parent.GetProperty("title").GetString());
        Assert.Equal(JsonValueKind.Null, parent.GetProperty("parentTaskId").ValueKind);
        var tasks = await TasksWithDependenciesAsync(project);
        Assert.Equal(new[] { parentReadableId, keptReadableId, waitingReadableId }.Order(), tasks.Keys.Order());
        Assert.Empty(tasks[keptReadableId].GetProperty("blocks").EnumerateArray());
        Assert.Empty(tasks[waitingReadableId].GetProperty("blockedBy").EnumerateArray());
        var schedule = await ScheduleOfAsync(project);
        Assert.Equal(new[] { parentReadableId, keptReadableId, waitingReadableId }, ReadableIds(schedule.GetProperty("tasks")));
        Assert.Empty(schedule.GetProperty("dependencies").EnumerateArray());
        Assert.DoesNotContain(deletedReadableId, tasks.Keys);
    }

    [Fact]
    public async Task DeleteSubtask_of_a_task_that_is_not_a_subtask_comes_back_with_BAD_USER_INPUT_and_deletes_nothing()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (taskId, readableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Not a subtask");

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { deleteSubtask(input: { taskId: "{{taskId}}" }) { deletedTaskId } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"{readableId} is not a subtask. Only subtasks can be deleted.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        Assert.Equal(new[] { readableId }, ReadableIds((await ScheduleOfAsync(project)).GetProperty("tasks")));
    }

    [Fact]
    public async Task DeleteSubtask_of_a_subtask_with_subtasks_of_its_own_comes_back_with_BAD_USER_INPUT_and_deletes_nothing()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (parentId, parentReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Parent");
        var (subtaskId, subtaskReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Subtask", parentId);
        var (_, childReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Write tests", subtaskId);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { deleteSubtask(input: { taskId: "{{subtaskId}}" }) { deletedTaskId } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            $"{subtaskReadableId} has a subtask of its own: {childReadableId} (Write tests). Delete it first.",
            error.GetProperty("message").GetString());
        Assert.Equal(
            new[] { parentReadableId, subtaskReadableId, childReadableId },
            ReadableIds((await ScheduleOfAsync(project)).GetProperty("tasks")));
    }

    [Fact]
    public async Task UpdateTask_keeps_a_subtask_under_its_parent_and_has_no_field_to_change_the_parent()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (parentId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Parent");
        var (otherId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Other parent");
        var (subtaskId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Subtask", parentId);

        var updated = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{subtaskId}}", title: "Renamed", priority: HIGH }) { title parentTaskId } }
            """);
        var refused = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{subtaskId}}", parentTaskId: "{{otherId}}" }) { parentTaskId } }
            """);

        Assert.False(updated.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.Equal("Renamed", updated.GetProperty("data").GetProperty("updateTask").GetProperty("title").GetString());
        Assert.Equal(parentId, updated.GetProperty("data").GetProperty("updateTask").GetProperty("parentTaskId").GetString());
        var error = Assert.Single(refused.GetProperty("errors").EnumerateArray());
        Assert.Equal(
            "The specified input object field `parentTaskId` does not exist.",
            error.GetProperty("message").GetString());
        var tasks = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { id parentTaskId } }
            """);
        var saved = tasks.GetProperty("data").GetProperty("tasks").EnumerateArray()
            .Single(t => t.GetProperty("id").GetString() == subtaskId);
        Assert.Equal(parentId, saved.GetProperty("parentTaskId").GetString());
    }

    [Fact]
    public async Task MoveTask_returns_the_new_status_and_the_tasks_query_shows_it()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var created = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Move me" }) { id } }
            """);
        var taskId = created.GetProperty("data").GetProperty("createTask").GetProperty("id").GetString();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{taskId}}", columnId: "{{project.InProgressColumnId}}" }) { id status columnId column { name category } } }
            """);

        var moved = json.GetProperty("data").GetProperty("moveTask");
        Assert.Equal(taskId, moved.GetProperty("id").GetString());
        Assert.Equal("IN_PROGRESS", moved.GetProperty("status").GetString());
        Assert.Equal(project.InProgressColumnId.ToString(), moved.GetProperty("columnId").GetString());
        Assert.Equal("In requirement state", moved.GetProperty("column").GetProperty("name").GetString());

        var tasksJson = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { id status } }
            """);
        var task = Assert.Single(tasksJson.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal("IN_PROGRESS", task.GetProperty("status").GetString());
    }

    [Fact]
    public async Task MoveTask_to_a_column_of_another_board_comes_back_with_the_NOT_FOUND_code()
    {
        TestProject project;
        Guid otherColumnId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            (_, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        }

        var created = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Stay" }) { id } }
            """);
        var taskId = created.GetProperty("data").GetProperty("createTask").GetProperty("id").GetString();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{taskId}}", columnId: "{{otherColumnId}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Column '{otherColumnId}' was not found on board '{project.BoardId}'.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Register_returns_the_account_without_the_password()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        const string password = ValidPassword;

        var json = await PostAnonymousGraphQLAsync($$"""
            mutation { register(input: { email: "{{email}}", password: "{{password}}" }) { id email } }
            """);

        var user = json.GetProperty("data").GetProperty("register");
        Assert.True(Guid.TryParse(user.GetProperty("id").GetString(), out _));
        Assert.Equal(email, user.GetProperty("email").GetString());
        Assert.DoesNotContain(password, json.GetRawText());

        var withSecrets = await PostAnonymousGraphQLAsync($$"""
            mutation { register(input: { email: "{{Guid.NewGuid():N}}@test.local", password: "{{password}}" }) { id password passwordHash } }
            """);
        var messages = withSecrets.GetProperty("errors").EnumerateArray()
            .Select(e => e.GetProperty("message").GetString())
            .ToList();
        Assert.Equal(
            new[]
            {
                "The field `password` does not exist on the type `User`.",
                "The field `passwordHash` does not exist on the type `User`."
            },
            messages);
    }

    [Fact]
    public async Task Register_with_an_email_that_is_already_registered_comes_back_with_BAD_USER_INPUT()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        var mutation = $$"""
            mutation { register(input: { email: "{{email}}", password: "Valid@Pass123" }) { id } }
            """;
        await PostAnonymousGraphQLAsync(mutation);

        var json = await PostAnonymousGraphQLAsync(mutation);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"An account with the email '{email}' already exists.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Register_without_a_password_is_refused_by_the_schema()
    {
        var json = await PostAnonymousGraphQLAsync($$"""
            mutation { register(input: { email: "{{Guid.NewGuid():N}}@test.local" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Contains("password", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Login_returns_a_token_that_identifies_the_user_who_logged_in()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        var userId = await RegisterAsync(email);

        var login = await PostAnonymousGraphQLAsync($$"""
            mutation { login(input: { email: "{{email}}", password: "{{ValidPassword}}" }) { accessToken tokenType expiresAt user { id email } } }
            """);

        var payload = login.GetProperty("data").GetProperty("login");
        Assert.Equal("Bearer", payload.GetProperty("tokenType").GetString());
        Assert.Equal(userId, payload.GetProperty("user").GetProperty("id").GetString());
        Assert.True(payload.GetProperty("expiresAt").GetDateTimeOffset() > DateTimeOffset.UtcNow);

        var me = await SendGraphQLAsync("query { me { id email } }", payload.GetProperty("accessToken").GetString());

        Assert.Equal(userId, me.GetProperty("data").GetProperty("me").GetProperty("id").GetString());
        Assert.Equal(email, me.GetProperty("data").GetProperty("me").GetProperty("email").GetString());
    }

    [Fact]
    public async Task A_wrong_password_and_an_unknown_email_get_the_same_INVALID_CREDENTIALS_error()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        await RegisterAsync(email);

        var wrongPassword = await PostAnonymousGraphQLAsync($$"""
            mutation { login(input: { email: "{{email}}", password: "Wrong@Pass123" }) { accessToken } }
            """);
        var unknownEmail = await PostAnonymousGraphQLAsync($$"""
            mutation { login(input: { email: "{{Guid.NewGuid():N}}@test.local", password: "{{ValidPassword}}" }) { accessToken } }
            """);

        var first = Assert.Single(wrongPassword.GetProperty("errors").EnumerateArray());
        var second = Assert.Single(unknownEmail.GetProperty("errors").EnumerateArray());
        Assert.Equal("INVALID_CREDENTIALS", first.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Invalid email or password.", first.GetProperty("message").GetString());
        Assert.Equal(first.GetProperty("message").GetString(), second.GetProperty("message").GetString());
        Assert.Equal(
            first.GetProperty("extensions").GetProperty("code").GetString(),
            second.GetProperty("extensions").GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("query { tasks { id } }")]
    [InlineData("query { projects(userId: \"00000000-0000-0000-0000-000000000001\") { id } }")]
    [InlineData("query { board(id: \"00000000-0000-0000-0000-000000000001\") { id } }")]
    [InlineData("query { me { id } }")]
    [InlineData("mutation { createTask(input: { boardId: \"00000000-0000-0000-0000-000000000001\", title: \"No token\" }) { id } }")]
    [InlineData("mutation { moveTask(input: { taskId: \"00000000-0000-0000-0000-000000000001\", columnId: \"00000000-0000-0000-0000-000000000001\" }) { id } }")]
    [InlineData("mutation { updateTask(input: { taskId: \"00000000-0000-0000-0000-000000000001\", title: \"No token\" }) { id } }")]
    [InlineData("query { backlog(projectId: \"00000000-0000-0000-0000-000000000001\") { totalCount } }")]
    [InlineData("mutation { addTaskDependency(input: { blockingTaskId: \"00000000-0000-0000-0000-000000000001\", blockedTaskId: \"00000000-0000-0000-0000-000000000002\" }) { blockedTask { id } } }")]
    [InlineData("mutation { createProject(input: { name: \"No token\" }) { id } }")]
    [InlineData("mutation { createBoard(input: { projectId: \"00000000-0000-0000-0000-000000000001\", name: \"No token\" }) { id } }")]
    [InlineData("mutation { assignTask(input: { taskId: \"00000000-0000-0000-0000-000000000001\", userId: \"00000000-0000-0000-0000-000000000002\" }) { id } }")]
    [InlineData("mutation { unassignTask(input: { taskId: \"00000000-0000-0000-0000-000000000001\", userId: \"00000000-0000-0000-0000-000000000002\" }) { id } }")]
    [InlineData("mutation { rankTask(input: { taskId: \"00000000-0000-0000-0000-000000000001\" }) { id } }")]
    [InlineData("query { workload(projectId: \"00000000-0000-0000-0000-000000000001\") { averageOpenTasks } }")]
    [InlineData("query { schedule(projectId: \"00000000-0000-0000-0000-000000000001\") { projectId } }")]
    [InlineData("mutation { addProjectMember(input: { projectId: \"00000000-0000-0000-0000-000000000001\", email: \"a@b.c\" }) { userId } }")]
    [InlineData("mutation { removeProjectMember(input: { projectId: \"00000000-0000-0000-0000-000000000001\", userId: \"00000000-0000-0000-0000-000000000002\" }) { userId } }")]
    [InlineData("mutation { deleteSubtask(input: { taskId: \"00000000-0000-0000-0000-000000000001\" }) { deletedTaskId } }")]
    [InlineData("mutation { createSprint(input: { boardId: \"00000000-0000-0000-0000-000000000001\", name: \"No token\", durationDays: 14 }) { id } }")]
    [InlineData("mutation { startSprint(input: { sprintId: \"00000000-0000-0000-0000-000000000001\" }) { id } }")]
    [InlineData("mutation { closeSprint(input: { sprintId: \"00000000-0000-0000-0000-000000000001\" }) { id } }")]
    [InlineData("mutation { deleteSprint(input: { sprintId: \"00000000-0000-0000-0000-000000000001\" }) { deletedSprintId } }")]
    [InlineData("mutation { addTasksToSprint(input: { sprintId: \"00000000-0000-0000-0000-000000000001\", taskIds: [\"00000000-0000-0000-0000-000000000002\"] }) { id } }")]
    [InlineData("mutation { removeTasksFromSprint(input: { sprintId: \"00000000-0000-0000-0000-000000000001\", taskIds: [\"00000000-0000-0000-0000-000000000002\"] }) { id } }")]
    [InlineData("query { taskComments(taskId: \"00000000-0000-0000-0000-000000000001\") { totalCount } }")]
    [InlineData("mutation { addTaskComment(input: { taskId: \"00000000-0000-0000-0000-000000000001\", body: \"No token\" }) { id } }")]
    [InlineData("query { projectSummary(projectId: \"00000000-0000-0000-0000-000000000001\") { totalCount } }")]
    [InlineData("mutation { setWorkloadThreshold(input: { projectId: \"00000000-0000-0000-0000-000000000001\", threshold: 3 }) { workloadThreshold } }")]
    [InlineData("query { notifications { totalCount } }")]
    [InlineData("query { taskHistory(taskId: \"00000000-0000-0000-0000-000000000001\") { totalCount } }")]
    [InlineData("query { projects(archived: true) { id } }")]
    [InlineData("mutation { archiveProject(input: { projectId: \"00000000-0000-0000-0000-000000000001\" }) { id } }")]
    [InlineData("mutation { restoreProject(input: { projectId: \"00000000-0000-0000-0000-000000000001\" }) { id } }")]
    public async Task Protected_operations_are_refused_without_a_token(string query)
    {
        var json = await PostAnonymousGraphQLAsync(query);

        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(json));
    }

    [Fact]
    public async Task A_token_signed_with_another_key_is_refused()
    {
        var forged = CreateToken("someone-elses-signing-key-0123456789-abcdefghij", DateTime.UtcNow, DateTime.UtcNow.AddHours(1));

        var json = await SendGraphQLAsync("query { me { id } }", forged);

        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(json));
    }

    [Fact]
    public async Task An_expired_token_is_refused()
    {
        var expired = CreateToken(TestApp.JwtKey, DateTime.UtcNow.AddHours(-2), DateTime.UtcNow.AddHours(-1));

        var json = await SendGraphQLAsync("query { me { id } }", expired);

        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(json));
    }

    [Fact]
    public async Task CreateTask_with_a_start_date_returns_it_and_the_tasks_query_shows_it()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "With dates", startDate: "2026-11-02T00:00:00Z", dueDate: "2026-11-09T00:00:00Z" }) { startDate dueDate } }
            """);

        var created = json.GetProperty("data").GetProperty("createTask");
        Assert.Equal(new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.Zero), created.GetProperty("startDate").GetDateTimeOffset());

        var tasks = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { startDate dueDate } }
            """);
        var task = Assert.Single(tasks.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal(new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.Zero), task.GetProperty("startDate").GetDateTimeOffset());
        Assert.Equal(new DateTimeOffset(2026, 11, 9, 0, 0, 0, TimeSpan.Zero), task.GetProperty("dueDate").GetDateTimeOffset());
    }

    [Fact]
    public async Task CreateTask_with_a_due_date_before_the_start_date_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Bad dates", startDate: "2026-11-09T00:00:00Z", dueDate: "2026-11-02T00:00:00Z" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("The due date cannot be before the start date.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task UpdateTask_saves_the_changes_and_the_tasks_query_shows_them()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();

        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation {
              updateTask(input: {
                taskId: "{{taskId}}"
                title: "Updated title"
                description: "Updated description"
                priority: HIGH
                startDate: "2026-11-02T00:00:00Z"
                dueDate: "2026-11-09T00:00:00Z"
              }) { id title description priority startDate dueDate }
            }
            """);

        var updated = json.GetProperty("data").GetProperty("updateTask");
        Assert.Equal("Updated title", updated.GetProperty("title").GetString());
        Assert.Equal("HIGH", updated.GetProperty("priority").GetString());

        var tasks = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            query { tasks(boardId: "{{boardId}}") { id title description priority startDate dueDate } }
            """);
        var task = Assert.Single(tasks.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal("Updated title", task.GetProperty("title").GetString());
        Assert.Equal("Updated description", task.GetProperty("description").GetString());
        Assert.Equal("HIGH", task.GetProperty("priority").GetString());
        Assert.Equal(new DateTimeOffset(2026, 11, 2, 0, 0, 0, TimeSpan.Zero), task.GetProperty("startDate").GetDateTimeOffset());
        Assert.Equal(new DateTimeOffset(2026, 11, 9, 0, 0, 0, TimeSpan.Zero), task.GetProperty("dueDate").GetDateTimeOffset());
    }

    [Fact]
    public async Task UpdateTask_clears_a_field_sent_as_null_and_keeps_the_fields_left_out()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();

        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", description: null }) { title description priority } }
            """);

        var updated = json.GetProperty("data").GetProperty("updateTask");
        Assert.Equal(JsonValueKind.Null, updated.GetProperty("description").ValueKind);
        Assert.Equal("Original title", updated.GetProperty("title").GetString());
        Assert.Equal("LOW", updated.GetProperty("priority").GetString());
    }

    [Fact]
    public async Task UpdateTask_with_an_empty_title_comes_back_with_BAD_USER_INPUT_and_changes_nothing()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();

        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", title: "", priority: CRITICAL }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Title cannot be empty or only spaces.", error.GetProperty("message").GetString());

        var tasks = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            query { tasks(boardId: "{{boardId}}") { title priority } }
            """);
        var task = Assert.Single(tasks.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal("Original title", task.GetProperty("title").GetString());
        Assert.Equal("LOW", task.GetProperty("priority").GetString());
    }

    [Fact]
    public async Task A_description_of_10000_characters_is_saved_by_createTask_and_updateTask()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();
        var description = new string('x', TaskItem.DescriptionMaxLength);

        var created = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { createTask(input: { boardId: "{{boardId}}", title: "Longest", description: "{{description}}" }) { description } }
            """);
        var updated = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", description: "{{description}}" }) { description } }
            """);

        Assert.Equal(description, created.GetProperty("data").GetProperty("createTask").GetProperty("description").GetString());
        Assert.Equal(description, updated.GetProperty("data").GetProperty("updateTask").GetProperty("description").GetString());
    }

    [Fact]
    public async Task A_description_longer_than_10000_characters_comes_back_with_BAD_USER_INPUT_and_saves_nothing()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();
        var tasksQuery = $$"""
            query { tasks(boardId: "{{boardId}}") { title description } }
            """;
        var before = (await PostGraphQLAsOwnerOfBoardAsync(boardId, tasksQuery)).GetProperty("data").GetRawText();
        var tooLong = new string('x', TaskItem.DescriptionMaxLength + 1);

        var created = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { createTask(input: { boardId: "{{boardId}}", title: "Never saved", description: "{{tooLong}}" }) { id } }
            """);
        var updated = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", title: "Never saved", description: "{{tooLong}}" }) { id } }
            """);

        foreach (var json in new[] { created, updated })
        {
            var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
            Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
            Assert.Equal("Description cannot be longer than 10000 characters.", error.GetProperty("message").GetString());
            Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        }
        Assert.Equal(before, (await PostGraphQLAsOwnerOfBoardAsync(boardId, tasksQuery)).GetProperty("data").GetRawText());
    }

    [Fact]
    public async Task Dates_are_saved_as_the_day_written_whatever_the_time_and_offset()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var created = (await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Offsets", startDate: "2026-12-05T00:00:00+07:00", dueDate: "2026-12-07T21:30:00-08:00" }) { id startDate dueDate } }
            """)).GetProperty("data").GetProperty("createTask");
        var taskId = created.GetProperty("id").GetString();
        var updated = (await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", startDate: "2026-12-10T23:59:00+12:00", dueDate: "2026-12-10T00:30:00-08:00" }) { startDate dueDate } }
            """)).GetProperty("data").GetProperty("updateTask");

        Assert.Equal(("2026-12-05T00:00:00Z", "2026-12-07T00:00:00Z"), Dates(created));
        Assert.Equal(("2026-12-10T00:00:00Z", "2026-12-10T00:00:00Z"), Dates(updated));
        var tasks = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { startDate dueDate } }
            """);
        Assert.Equal(("2026-12-10T00:00:00Z", "2026-12-10T00:00:00Z"),
            Dates(Assert.Single(tasks.GetProperty("data").GetProperty("tasks").EnumerateArray())));
    }

    [Fact]
    public async Task UpdateTask_with_a_due_date_before_the_start_date_comes_back_with_BAD_USER_INPUT_and_saves_nothing()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();

        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", title: "Not saved", priority: CRITICAL, startDate: "2026-12-09T00:00:00Z", dueDate: "2026-12-02T00:00:00Z" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("The due date cannot be before the start date.", error.GetProperty("message").GetString());
        var tasks = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            query { tasks(boardId: "{{boardId}}") { title priority startDate dueDate } }
            """);
        var task = Assert.Single(tasks.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal("Original title", task.GetProperty("title").GetString());
        Assert.Equal("LOW", task.GetProperty("priority").GetString());
        Assert.Equal(JsonValueKind.Null, task.GetProperty("startDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, task.GetProperty("dueDate").ValueKind);
    }

    [Fact]
    public async Task UpdateTask_with_only_a_due_date_before_the_saved_start_date_is_refused_and_keeps_both_dates()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();
        var scheduled = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", startDate: "2026-12-05T00:00:00Z", dueDate: "2026-12-09T00:00:00Z" }) { id } }
            """);
        Assert.False(scheduled.TryGetProperty("errors", out var scheduleErrors), scheduleErrors.ToString());

        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", dueDate: "2026-12-04T00:00:00Z" }) { id } }
            """);

        Assert.Equal("BAD_USER_INPUT", ErrorCode(json));
        var tasks = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            query { tasks(boardId: "{{boardId}}") { startDate dueDate } }
            """);
        Assert.Equal(("2026-12-05T00:00:00Z", "2026-12-09T00:00:00Z"),
            Dates(Assert.Single(tasks.GetProperty("data").GetProperty("tasks").EnumerateArray())));
    }

    [Fact]
    public async Task UpdateTask_clears_a_date_sent_as_null_and_keeps_the_other_one()
    {
        var (boardId, taskId) = await GivenTaskThroughTheApiAsync();
        var scheduled = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", startDate: "2026-12-05T00:00:00Z", dueDate: "2026-12-09T00:00:00Z" }) { id } }
            """);
        Assert.False(scheduled.TryGetProperty("errors", out var scheduleErrors), scheduleErrors.ToString());

        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", startDate: null }) { startDate dueDate } }
            """);

        var updated = json.GetProperty("data").GetProperty("updateTask");
        Assert.Equal(JsonValueKind.Null, updated.GetProperty("startDate").ValueKind);
        Assert.Equal("2026-12-09T00:00:00Z", updated.GetProperty("dueDate").GetString());
    }

    [Fact]
    public async Task Dates_saved_by_updateTask_are_the_same_in_tasks_backlog_and_workload()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (taskId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Scheduled");
        var assigned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{project.MemberId}}" }) { id } }
            """);
        Assert.False(assigned.TryGetProperty("errors", out var assignErrors), assignErrors.ToString());

        var updated = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", startDate: "2026-12-05T00:00:00Z", dueDate: "2026-12-09T00:00:00Z" }) { startDate dueDate } }
            """);

        var expected = ("2026-12-05T00:00:00Z", "2026-12-09T00:00:00Z");
        Assert.Equal(expected, Dates(updated.GetProperty("data").GetProperty("updateTask")));
        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query {
              tasks(boardId: "{{project.BoardId}}") { startDate dueDate }
              backlog(projectId: "{{project.ProjectId}}") { items { startDate dueDate } }
              workload(projectId: "{{project.ProjectId}}") { members { openTasks { startDate dueDate } } }
            }
            """);
        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var data = json.GetProperty("data");
        Assert.Equal(expected, Dates(Assert.Single(data.GetProperty("tasks").EnumerateArray())));
        Assert.Equal(expected, Dates(Assert.Single(data.GetProperty("backlog").GetProperty("items").EnumerateArray())));
        var member = Assert.Single(data.GetProperty("workload").GetProperty("members").EnumerateArray());
        Assert.Equal(expected, Dates(Assert.Single(member.GetProperty("openTasks").EnumerateArray())));
    }

    [Fact]
    public async Task Schedule_shows_the_saved_dates_and_dependencies_and_follows_date_changes()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (designId, designKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "Design");
        var (buildId, buildKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "Build");
        var planned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation {
              design: updateTask(input: { taskId: "{{designId}}", startDate: "2026-12-01T00:00:00Z", dueDate: "2026-12-04T00:00:00Z" }) { id }
              build: updateTask(input: { taskId: "{{buildId}}", startDate: "2026-12-05T00:00:00Z", dueDate: "2026-12-11T00:00:00Z" }) { id }
            }
            """);
        Assert.False(planned.TryGetProperty("errors", out var planErrors), planErrors.ToString());
        var linked = await AddTaskDependencyAsync(project, designId, buildId);
        Assert.False(linked.TryGetProperty("errors", out var linkErrors), linkErrors.ToString());

        var schedule = await ScheduleOfAsync(project);

        Assert.Equal(project.ProjectId.ToString(), schedule.GetProperty("projectId").GetString());
        var tasks = schedule.GetProperty("tasks").EnumerateArray().ToList();
        Assert.Equal(new[] { designKey, buildKey }, tasks.Select(t => t.GetProperty("readableId").GetString()));
        Assert.Equal(("2026-12-01T00:00:00Z", "2026-12-04T00:00:00Z"), Dates(tasks[0]));
        Assert.Equal(("2026-12-05T00:00:00Z", "2026-12-11T00:00:00Z"), Dates(tasks[1]));
        var dependency = Assert.Single(schedule.GetProperty("dependencies").EnumerateArray());
        Assert.Equal(designId, dependency.GetProperty("blockingTaskId").GetString());
        Assert.Equal(buildId, dependency.GetProperty("blockedTaskId").GetString());

        var moved = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{buildId}}", dueDate: "2026-12-15T00:00:00Z" }) { id } }
            """);
        Assert.False(moved.TryGetProperty("errors", out var moveErrors), moveErrors.ToString());

        var after = (await ScheduleOfAsync(project)).GetProperty("tasks").EnumerateArray()
            .Single(t => t.GetProperty("id").GetString() == buildId);
        Assert.Equal(("2026-12-05T00:00:00Z", "2026-12-15T00:00:00Z"), Dates(after));
        var board = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { id startDate dueDate } }
            """);
        var onBoard = board.GetProperty("data").GetProperty("tasks").EnumerateArray()
            .Single(t => t.GetProperty("id").GetString() == buildId);
        Assert.Equal(Dates(after), Dates(onBoard));
    }

    [Fact]
    public async Task A_full_schedule_query_uses_less_than_half_of_the_cost_limit()
    {
        const string query = """
            query GetSchedule($projectId: UUID!) {
              schedule(projectId: $projectId) {
                projectId
                tasks {
                  id readableId title status priority startDate dueDate boardId parentTaskId
                  column { id name category }
                  assignees { id userName }
                }
                dependencies { blockingTaskId blockedTaskId }
              }
            }
            """;

        var cost = await FieldCostAsync(query, new { projectId = Guid.NewGuid() });

        Assert.InRange(cost, 1, CostLimit / 2);
    }

    [Fact]
    public async Task UpdateTask_without_a_task_id_is_refused_by_the_schema()
    {
        var json = await PostGraphQLAsync("""
            mutation { updateTask(input: { title: "No id" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Contains("taskId", error.GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("where: { status: { eq: IN_PROGRESS } }", "Login API|Signup API")]
    [InlineData("where: { priority: { in: [HIGH, CRITICAL] } }", "Login API|Login tests|Signup API")]
    [InlineData("where: { status: { neq: DONE }, priority: { eq: HIGH } }", "Login API|Signup API")]
    [InlineData("where: { or: [{ status: { eq: BACKLOG } }, { priority: { eq: CRITICAL } }] }", "Login page|Login tests")]
    [InlineData("search: \"LOGIN\"", "Login API|Login page|Login tests")]
    [InlineData("search: \"login\", where: { priority: { eq: HIGH } }", "Login API")]
    public async Task Backlog_applies_the_search_and_the_filters_sent_by_the_frontend(string arguments, string expected)
    {
        var project = await GivenBacklogAsync();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", {{arguments}}) { items { title } } }
            """);

        Assert.Equal(expected.Split('|'), BacklogTitles(json));
    }

    [Theory]
    [InlineData(WebBacklogQuery)]
    [InlineData(MobileBacklogQuery)]
    public async Task Backlog_takes_the_filter_as_a_variable_within_the_cost_limit(string query)
    {
        var project = await GivenBacklogAsync();

        var json = await SendGraphQLAsync(
            query,
            TokenFor(project.MemberId),
            new
            {
                projectId = project.ProjectId,
                search = (string?)null,
                where = new { status = new { @in = new[] { "BACKLOG", "DONE" } } },
                page = 1,
                pageSize = 20
            });

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.Equal(new[] { "Login page", "Login tests" }, BacklogTitles(json));
    }

    [Fact]
    public async Task Backlog_can_list_only_the_tasks_that_are_not_subtasks()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (parentId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Parent");
        await CreateTaskThroughTheApiAsync(project.BoardId, "Child", parentId);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", where: { parentTaskId: { eq: null } }) { items { title } } }
            """);

        Assert.Equal(new[] { "Parent" }, BacklogTitles(json));
    }

    [Fact]
    public async Task Backlog_returns_each_tasks_story_points_and_null_when_it_has_none()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (estimatedId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Estimated");
        await CreateTaskThroughTheApiAsync(project.BoardId, "Not estimated");
        await using (var db = database.CreateDbContext())
        {
            var estimated = await db.Set<TaskItem>().SingleAsync(t => t.Id == Guid.Parse(estimatedId));
            estimated.SetStoryPoints(3);
            await db.SaveChangesAsync();
        }

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}") { items { title storyPoints } } }
            """);

        var items = json.GetProperty("data").GetProperty("backlog").GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(new[] { "Estimated", "Not estimated" }, items.Select(i => i.GetProperty("title").GetString()));
        Assert.Equal(3, items[0].GetProperty("storyPoints").GetInt32());
        Assert.Equal(JsonValueKind.Null, items[1].GetProperty("storyPoints").ValueKind);
    }

    [Fact]
    public async Task Backlog_returns_the_requested_page_with_its_metadata()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        foreach (var title in new[] { "One", "Two", "Three" })
            await CreateTaskThroughTheApiAsync(project.BoardId, title);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query {
              backlog(projectId: "{{project.ProjectId}}", page: 2, pageSize: 2) {
                items { readableId title status }
                totalCount page pageSize totalPages hasNextPage hasPreviousPage
              }
            }
            """);

        Assert.Equal(new[] { "Three" }, BacklogTitles(json));
        var backlog = json.GetProperty("data").GetProperty("backlog");
        var item = Assert.Single(backlog.GetProperty("items").EnumerateArray());
        Assert.Equal($"{project.Key}-3", item.GetProperty("readableId").GetString());
        Assert.Equal("BACKLOG", item.GetProperty("status").GetString());
        Assert.Equal(3, backlog.GetProperty("totalCount").GetInt32());
        Assert.Equal(2, backlog.GetProperty("page").GetInt32());
        Assert.Equal(2, backlog.GetProperty("pageSize").GetInt32());
        Assert.Equal(2, backlog.GetProperty("totalPages").GetInt32());
        Assert.False(backlog.GetProperty("hasNextPage").GetBoolean());
        Assert.True(backlog.GetProperty("hasPreviousPage").GetBoolean());
    }

    [Fact]
    public async Task Backlog_with_a_page_size_over_the_limit_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", pageSize: 500) { totalCount } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Page size must be between 1 and 100.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Backlog_of_an_unknown_project_comes_back_with_the_NOT_FOUND_code()
    {
        var projectId = Guid.NewGuid();

        var json = await PostGraphQLAsync($$"""
            query { backlog(projectId: "{{projectId}}") { totalCount } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Project '{projectId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Backlog_of_a_project_the_user_is_not_a_member_of_comes_back_with_NOT_FOUND_and_no_tasks()
    {
        var project = await GivenBacklogAsync();

        var json = await PostGraphQLAsync($$"""
            query { backlog(projectId: "{{project.ProjectId}}") { totalCount items { title } } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
    }

    [Theory]
    [InlineData("where: { title: { eq: \"x\" } }", "title")]
    [InlineData("where: { createdBy: { passwordHash: { eq: \"x\" } } }", "createdBy")]
    public async Task Backlog_refuses_filters_on_fields_it_does_not_offer(string arguments, string field)
    {
        var json = await PostGraphQLAsync($$"""
            query { backlog(projectId: "{{Guid.NewGuid()}}", {{arguments}}) { totalCount } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Contains($"`{field}`", error.GetProperty("message").GetString());
        Assert.False(json.TryGetProperty("data", out var data) && data.ValueKind != JsonValueKind.Null);
    }

    [Fact]
    public async Task AddTaskDependency_shows_the_dependency_on_both_tasks_in_the_right_direction()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var a = await CreateTaskThroughTheApiAsync(project.BoardId, "Task A");
        var b = await CreateTaskThroughTheApiAsync(project.BoardId, "Task B");

        var json = await AddTaskDependencyAsync(project, a.Id, b.Id);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var payload = json.GetProperty("data").GetProperty("addTaskDependency");
        Assert.Equal(new[] { b.ReadableId }, ReadableIds(payload.GetProperty("blockingTask").GetProperty("blocks")));
        Assert.Equal(new[] { a.ReadableId }, ReadableIds(payload.GetProperty("blockedTask").GetProperty("blockedBy")));

        var tasks = await TasksWithDependenciesAsync(project);
        Assert.Equal(new[] { b.ReadableId }, ReadableIds(tasks[a.ReadableId].GetProperty("blocks")));
        Assert.Empty(ReadableIds(tasks[a.ReadableId].GetProperty("blockedBy")));
        Assert.Equal(new[] { a.ReadableId }, ReadableIds(tasks[b.ReadableId].GetProperty("blockedBy")));
        Assert.Empty(ReadableIds(tasks[b.ReadableId].GetProperty("blocks")));
    }

    [Fact]
    public async Task AddTaskDependency_that_closes_a_cycle_comes_back_with_BAD_USER_INPUT_and_is_not_saved()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var a = await CreateTaskThroughTheApiAsync(project.BoardId, "Task A");
        var b = await CreateTaskThroughTheApiAsync(project.BoardId, "Task B");
        var c = await CreateTaskThroughTheApiAsync(project.BoardId, "Task C");
        await AddTaskDependencyAsync(project, a.Id, b.Id);
        await AddTaskDependencyAsync(project, b.Id, c.Id);

        var json = await AddTaskDependencyAsync(project, c.Id, a.Id);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            $"{c.ReadableId} can't block {a.ReadableId}: {a.ReadableId} already blocks {c.ReadableId} " +
            $"({a.ReadableId} → {b.ReadableId} → {c.ReadableId}), so this would create a cycle.",
            error.GetProperty("message").GetString());

        var tasks = await TasksWithDependenciesAsync(project);
        Assert.Empty(ReadableIds(tasks[c.ReadableId].GetProperty("blocks")));
        Assert.Empty(ReadableIds(tasks[a.ReadableId].GetProperty("blockedBy")));
        Assert.Equal(new[] { b.ReadableId }, ReadableIds(tasks[a.ReadableId].GetProperty("blocks")));
        Assert.Equal(new[] { c.ReadableId }, ReadableIds(tasks[b.ReadableId].GetProperty("blocks")));
    }

    [Fact]
    public async Task AddTaskDependency_between_projects_comes_back_with_BAD_USER_INPUT()
    {
        TestProject mine, other;
        await using (var db = database.CreateDbContext())
        {
            mine = await TestData.CreateProjectAsync(db);
            other = await TestData.CreateProjectAsync(db);
            await TestData.AddMemberAsync(db, other.ProjectId, ProjectRole.Writer, mine.MemberId);
        }
        var a = await CreateTaskThroughTheApiAsync(mine.BoardId, "Mine");
        var foreign = await CreateTaskThroughTheApiAsync(other.BoardId, "Foreign");

        var json = await AddTaskDependencyAsync(mine, a.Id, foreign.Id);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            $"{a.ReadableId} and {foreign.ReadableId} are in different projects. A task can only block a task of the same project.",
            error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task AddTaskDependency_by_a_reader_comes_back_with_AUTH_NOT_AUTHORIZED()
    {
        TestProject project;
        Guid readerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
        }
        var a = await CreateTaskThroughTheApiAsync(project.BoardId, "Task A");
        var b = await CreateTaskThroughTheApiAsync(project.BoardId, "Task B");

        var json = await SendGraphQLAsync(AddTaskDependencyMutation(a.Id, b.Id), TokenFor(readerId));

        Assert.Equal("AUTH_NOT_AUTHORIZED", ErrorCode(json));
    }

    [Fact]
    public async Task CreateProject_makes_the_logged_in_user_owner_and_the_projects_query_lists_it()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        var userId = await RegisterAsync(email);
        var token = await LoginAsync(email);
        var key = "K" + Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();

        var json = await SendGraphQLAsync($$"""
            mutation {
              createProject(input: { name: "  API project  ", key: "{{key.ToLowerInvariant()}}", description: "Made through the API" }) {
                id key name description role
                boards { name columns { name } }
                projectMembers { userId role }
              }
            }
            """, token);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var project = json.GetProperty("data").GetProperty("createProject");
        Assert.Equal(key, project.GetProperty("key").GetString());
        Assert.Equal("API project", project.GetProperty("name").GetString());
        Assert.Equal("Made through the API", project.GetProperty("description").GetString());
        Assert.Equal("OWNER", project.GetProperty("role").GetString());
        var board = Assert.Single(project.GetProperty("boards").EnumerateArray());
        Assert.Equal("Board", board.GetProperty("name").GetString());
        Assert.Equal(
            new[] { "Backlog", "To do", "In progress", "Done" },
            board.GetProperty("columns").EnumerateArray().Select(c => c.GetProperty("name").GetString()));
        var member = Assert.Single(project.GetProperty("projectMembers").EnumerateArray());
        Assert.Equal(userId, member.GetProperty("userId").GetString());
        Assert.Equal("OWNER", member.GetProperty("role").GetString());

        var listed = await SendGraphQLAsync($$"""
            query { projects(userId: "{{userId}}") { id key role } }
            """, token);
        var listedProject = Assert.Single(listed.GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(project.GetProperty("id").GetString(), listedProject.GetProperty("id").GetString());
        Assert.Equal("OWNER", listedProject.GetProperty("role").GetString());
    }

    [Theory]
    [InlineData("name: \"\"", "Project name cannot be empty or only spaces.")]
    [InlineData("name: \"   \"", "Project name cannot be empty or only spaces.")]
    [InlineData("name: \"Website\", key: \"WEB-1\"", "Project key must be 2 to 10 letters or digits (A-Z, 0-9).")]
    public async Task CreateProject_with_wrong_input_comes_back_with_BAD_USER_INPUT(string fields, string message)
    {
        var json = await PostGraphQLAsync($$"""
            mutation { createProject(input: { {{fields}} }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task AddProjectMember_gives_the_account_access_to_the_project()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var email = $"{Guid.NewGuid():N}@test.local";
        var userId = await RegisterAsync(email);
        var token = await LoginAsync(email);
        Assert.Equal("NOT_FOUND", ErrorCode(await SendGraphQLAsync(BacklogOf(project), token)));

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{email}}", role: READER }) { projectId userId userName role } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var member = json.GetProperty("data").GetProperty("addProjectMember");
        Assert.Equal(userId, member.GetProperty("userId").GetString());
        Assert.Equal(email, member.GetProperty("userName").GetString());
        Assert.Equal("READER", member.GetProperty("role").GetString());

        var projects = await SendGraphQLAsync($$"""query { projects(userId: "{{userId}}") { id role } }""", token);
        var listed = Assert.Single(projects.GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(project.ProjectId.ToString(), listed.GetProperty("id").GetString());
        Assert.Equal("READER", listed.GetProperty("role").GetString());
        var backlog = await SendGraphQLAsync(BacklogOf(project), token);
        Assert.False(backlog.TryGetProperty("errors", out var backlogErrors), backlogErrors.ToString());
    }

    [Fact]
    public async Task RemoveProjectMember_ends_the_access_of_the_removed_account()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var email = $"{Guid.NewGuid():N}@test.local";
        var userId = await RegisterAsync(email);
        var token = await LoginAsync(email);
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{email}}" }) { userId } }
            """);
        Assert.False((await SendGraphQLAsync(BacklogOf(project), token)).TryGetProperty("errors", out _));

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{userId}}" }) { userId role } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var removed = json.GetProperty("data").GetProperty("removeProjectMember");
        Assert.Equal(userId, removed.GetProperty("userId").GetString());
        Assert.Equal("WRITER", removed.GetProperty("role").GetString());
        Assert.Equal("NOT_FOUND", ErrorCode(await SendGraphQLAsync(BacklogOf(project), token)));
        var projects = await SendGraphQLAsync($$"""query { projects(userId: "{{userId}}") { id } }""", token);
        Assert.Empty(projects.GetProperty("data").GetProperty("projects").EnumerateArray());
    }

    [Fact]
    public async Task A_removed_member_who_is_added_back_gets_access_again_with_the_new_role()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var email = $"{Guid.NewGuid():N}@test.local";
        var userId = await RegisterAsync(email);
        var token = await LoginAsync(email);
        var added = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{email}}", role: WRITER }) { userId } }
            """);
        Assert.False(added.TryGetProperty("errors", out var addErrors), addErrors.ToString());
        var removed = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{userId}}" }) { userId } }
            """);
        Assert.False(removed.TryGetProperty("errors", out var removeErrors), removeErrors.ToString());
        Assert.Equal("NOT_FOUND", ErrorCode(await SendGraphQLAsync(BacklogOf(project), token)));

        var addedBack = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{email}}", role: READER }) { userId } }
            """);

        Assert.False(addedBack.TryGetProperty("errors", out var errors), errors.ToString());
        var projects = await SendGraphQLAsync("query { projects { id role } }", token);
        var listed = Assert.Single(projects.GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(project.ProjectId.ToString(), listed.GetProperty("id").GetString());
        Assert.Equal("READER", listed.GetProperty("role").GetString());
        Assert.False((await SendGraphQLAsync(BacklogOf(project), token)).TryGetProperty("errors", out var backlogErrors), backlogErrors.ToString());
        var created = await SendGraphQLAsync($$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Added" }) { id } }
            """, token);
        Assert.Equal("AUTH_NOT_AUTHORIZED", ErrorCode(created));
    }

    [Fact]
    public async Task A_removed_member_cannot_add_themselves_back()
    {
        TestProject project;
        (Guid Id, string Email) account;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            account = await TestData.CreateAccountAsync(db);
            await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer, account.Id);
        }
        var removed = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{account.Id}}" }) { userId } }
            """);
        Assert.False(removed.TryGetProperty("errors", out var removeErrors), removeErrors.ToString());

        var json = await SendGraphQLAsync($$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{account.Email}}", role: WRITER }) { userId } }
            """, TokenFor(account.Id));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.GetProperty("message").GetString());
        await AssertMembersBoardsAndSprintsUnchangedAsync(project);
    }

    [Fact]
    public async Task RemoveProjectMember_of_the_owner_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{project.MemberId}}" }) { userId } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.EndsWith("is the owner of this project and can't be removed.", error.GetProperty("message").GetString());
        Assert.False((await PostGraphQLAsMemberAsync(project, BacklogOf(project))).TryGetProperty("errors", out _));
    }

    [Fact]
    public async Task AddProjectMember_as_OWNER_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project;
        (Guid Id, string Email) account;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            account = await TestData.CreateAccountAsync(db);
        }

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{account.Email}}", role: OWNER }) { userId } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            "A project has only one owner. New members can be readers or writers.",
            error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task AddProjectMember_by_a_reader_comes_back_with_AUTH_NOT_AUTHORIZED()
    {
        TestProject project;
        Guid readerId;
        (Guid Id, string Email) account;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
            account = await TestData.CreateAccountAsync(db);
        }

        var json = await SendGraphQLAsync($$"""
            mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "{{account.Email}}" }) { userId } }
            """, TokenFor(readerId));

        Assert.Equal("AUTH_NOT_AUTHORIZED", ErrorCode(json));
    }

    [Theory]
    [InlineData("tasks", false)]
    [InlineData("board", false)]
    [InlineData("backlog", false)]
    [InlineData("createTask", false)]
    [InlineData("moveTask", false)]
    [InlineData("updateTask", false)]
    [InlineData("addTaskDependency", false)]
    [InlineData("tasks", true)]
    [InlineData("board", true)]
    [InlineData("backlog", true)]
    [InlineData("createTask", true)]
    [InlineData("moveTask", true)]
    [InlineData("updateTask", true)]
    [InlineData("addTaskDependency", true)]
    [InlineData("assignTask", false)]
    [InlineData("unassignTask", false)]
    [InlineData("assignTask", true)]
    [InlineData("unassignTask", true)]
    [InlineData("rankTask", false)]
    [InlineData("rankTask", true)]
    [InlineData("workload", false)]
    [InlineData("workload", true)]
    [InlineData("createBoard", false)]
    [InlineData("createBoard", true)]
    [InlineData("addProjectMember", false)]
    [InlineData("addProjectMember", true)]
    [InlineData("removeProjectMember", false)]
    [InlineData("removeProjectMember", true)]
    [InlineData("schedule", false)]
    [InlineData("schedule", true)]
    [InlineData("deleteSubtask", false)]
    [InlineData("deleteSubtask", true)]
    [InlineData("createSprint", false)]
    [InlineData("createSprint", true)]
    [InlineData("startSprint", false)]
    [InlineData("startSprint", true)]
    [InlineData("closeSprint", false)]
    [InlineData("closeSprint", true)]
    [InlineData("deleteSprint", false)]
    [InlineData("deleteSprint", true)]
    [InlineData("addTasksToSprint", false)]
    [InlineData("addTasksToSprint", true)]
    [InlineData("removeTasksFromSprint", false)]
    [InlineData("removeTasksFromSprint", true)]
    [InlineData("taskComments", false)]
    [InlineData("taskComments", true)]
    [InlineData("addTaskComment", false)]
    [InlineData("addTaskComment", true)]
    [InlineData("projectSummary", false)]
    [InlineData("projectSummary", true)]
    [InlineData("setWorkloadThreshold", false)]
    [InlineData("setWorkloadThreshold", true)]
    [InlineData("taskHistory", false)]
    [InlineData("taskHistory", true)]
    [InlineData("archiveProject", false)]
    [InlineData("archiveProject", true)]
    [InlineData("restoreProject", false)]
    [InlineData("restoreProject", true)]
    public async Task Someone_who_is_not_or_no_longer_a_member_gets_NOT_FOUND_and_changes_nothing(string operation, bool wasMember)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        (Guid Id, string Email) outsider;
        await using (var db = database.CreateDbContext())
        {
            outsider = await TestData.CreateAccountAsync(db);
            if (wasMember)
                await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer, outsider.Id);
        }
        if (wasMember)
        {
            var removed = await PostGraphQLAsMemberAsync(project, $$"""
                mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{outsider.Id}}" }) { userId } }
                """);
            Assert.False(removed.TryGetProperty("errors", out var removeErrors), removeErrors.ToString());
        }

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(outsider.Id));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(NotFoundMessage(operation, project, taskId, otherTaskId, sprintId), error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        await AssertTasksUnchangedAsync(project);
        await AssertMembersBoardsAndSprintsUnchangedAsync(project);
        Assert.NotNull(await SavedSprintStateAsync(sprintId));
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Theory]
    [InlineData("tasks")]
    [InlineData("board")]
    [InlineData("backlog")]
    [InlineData("workload")]
    [InlineData("createTask")]
    [InlineData("moveTask")]
    [InlineData("updateTask")]
    [InlineData("addTaskDependency")]
    [InlineData("assignTask")]
    [InlineData("unassignTask")]
    [InlineData("rankTask")]
    [InlineData("createBoard")]
    [InlineData("addProjectMember")]
    [InlineData("removeProjectMember")]
    [InlineData("schedule")]
    [InlineData("deleteSubtask")]
    [InlineData("createSprint")]
    [InlineData("startSprint")]
    [InlineData("closeSprint")]
    [InlineData("deleteSprint")]
    [InlineData("addTasksToSprint")]
    [InlineData("removeTasksFromSprint")]
    [InlineData("taskComments")]
    [InlineData("addTaskComment")]
    [InlineData("projectSummary")]
    [InlineData("setWorkloadThreshold")]
    [InlineData("taskHistory")]
    [InlineData("archiveProject")]
    [InlineData("restoreProject")]
    public async Task The_owner_of_a_deleted_project_no_longer_sees_it_and_gets_NOT_FOUND(string operation)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        await using (var db = database.CreateDbContext())
            await db.projects
                .IgnoreQueryFilters()
                .Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var json = await PostGraphQLAsMemberAsync(project, AccessQuery(operation, project, taskId, otherTaskId, sprintId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(NotFoundMessage(operation, project, taskId, otherTaskId, sprintId), error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        var projects = await PostGraphQLAsMemberAsync(project, "query { projects { id } }");
        Assert.Empty(projects.GetProperty("data").GetProperty("projects").EnumerateArray());
        await AssertTasksUnchangedAsync(project);
        await AssertMembersBoardsAndSprintsUnchangedAsync(project);
        Assert.NotNull(await SavedSprintStateAsync(sprintId));
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Theory]
    [InlineData("tasks")]
    [InlineData("board")]
    [InlineData("backlog")]
    [InlineData("schedule")]
    [InlineData("taskComments")]
    [InlineData("projectSummary")]
    [InlineData("taskHistory")]
    public async Task A_reader_can_read_the_project(string operation)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid readerId;
        await using (var db = database.CreateDbContext())
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(readerId));

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
    }

    [Theory]
    [InlineData("createTask", "Only writers and owners of the project can create tasks.")]
    [InlineData("moveTask", "Only writers and owners of the project can move tasks.")]
    [InlineData("updateTask", "Only writers and owners of the project can edit tasks.")]
    [InlineData("addTaskDependency", "Only writers and owners of the project can add dependencies.")]
    [InlineData("assignTask", "Only writers and owners of the project can assign tasks.")]
    [InlineData("unassignTask", "Only writers and owners of the project can unassign tasks.")]
    [InlineData("rankTask", "Only writers and owners of the project can change the backlog order.")]
    [InlineData("deleteSubtask", "Only writers and owners of the project can delete subtasks.")]
    [InlineData("addTasksToSprint", "Only writers and owners of the project can change the tasks of a sprint.")]
    [InlineData("removeTasksFromSprint", "Only writers and owners of the project can change the tasks of a sprint.")]
    [InlineData("addTaskComment", "Only writers and owners of the project can comment on tasks.")]
    public async Task A_reader_cannot_change_tasks(string operation, string message)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid readerId;
        await using (var db = database.CreateDbContext())
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(readerId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        await AssertTasksUnchangedAsync(project);
    }

    [Theory]
    [InlineData("createTask")]
    [InlineData("moveTask")]
    [InlineData("updateTask")]
    [InlineData("addTaskDependency")]
    [InlineData("assignTask")]
    [InlineData("unassignTask")]
    [InlineData("rankTask")]
    [InlineData("deleteSubtask")]
    [InlineData("addTasksToSprint")]
    [InlineData("removeTasksFromSprint")]
    [InlineData("addTaskComment")]
    public async Task A_writer_can_change_tasks(string operation)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid writerId;
        await using (var db = database.CreateDbContext())
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(writerId));

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
    }

    [Fact]
    public async Task ArchiveProject_moves_the_project_to_the_archived_list_of_every_member_and_restoreProject_brings_it_back()
    {
        var (project, taskId, _, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid writerId;
        await using (var db = database.CreateDbContext())
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
        var writer = TokenFor(writerId);
        var commented = await SendGraphQLAsync(AccessQuery("addTaskComment", project, taskId, taskId, sprintId), writer);
        Assert.False(commented.TryGetProperty("errors", out var commentErrors), commentErrors.ToString());
        var updated = await SendGraphQLAsync(AccessQuery("updateTask", project, taskId, taskId, sprintId), writer);
        Assert.False(updated.TryGetProperty("errors", out var updateErrors), updateErrors.ToString());
        const string archivedList = """
            query { projects(archived: true) { id isArchived archivedAt role boards { id } sprints { id } projectMembers { userId } } }
            """;
        var history = $$"""query { taskHistory(taskId: "{{taskId}}") { totalCount } }""";
        var comments = $$"""query { taskComments(taskId: "{{taskId}}") { totalCount } }""";

        var archived = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { archiveProject(input: { projectId: "{{project.ProjectId}}" }) { id isArchived archivedAt role } }
            """);

        var archivedProject = archived.GetProperty("data").GetProperty("archiveProject");
        Assert.Equal(project.ProjectId.ToString(), archivedProject.GetProperty("id").GetString());
        Assert.True(archivedProject.GetProperty("isArchived").GetBoolean());
        Assert.Equal("OWNER", archivedProject.GetProperty("role").GetString());
        var archivedAt = archivedProject.GetProperty("archivedAt").GetString();
        Assert.NotNull(archivedAt);
        Assert.Empty((await SendGraphQLAsync("query { projects { id } }", writer)).GetProperty("data").GetProperty("projects").EnumerateArray());
        var listed = Assert.Single((await SendGraphQLAsync(archivedList, writer)).GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(project.ProjectId.ToString(), listed.GetProperty("id").GetString());
        Assert.True(listed.GetProperty("isArchived").GetBoolean());
        Assert.Equal(archivedAt, listed.GetProperty("archivedAt").GetString());
        Assert.Equal("WRITER", listed.GetProperty("role").GetString());
        Assert.Equal(project.BoardId.ToString(), Assert.Single(listed.GetProperty("boards").EnumerateArray()).GetProperty("id").GetString());
        Assert.Equal(sprintId.ToString(), Assert.Single(listed.GetProperty("sprints").EnumerateArray()).GetProperty("id").GetString());
        Assert.Equal(2, listed.GetProperty("projectMembers").GetArrayLength());
        Assert.Empty((await SendGraphQLAsync("query { tasks { id } }", writer)).GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal(2, (await SendGraphQLAsync(AccessQuery("tasks", project, taskId, taskId, sprintId), writer))
            .GetProperty("data").GetProperty("tasks").GetArrayLength());
        Assert.Equal(1, (await SendGraphQLAsync(comments, writer)).GetProperty("data").GetProperty("taskComments").GetProperty("totalCount").GetInt32());
        Assert.Equal(1, (await SendGraphQLAsync(history, writer)).GetProperty("data").GetProperty("taskHistory").GetProperty("totalCount").GetInt32());
        var again = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { archiveProject(input: { projectId: "{{project.ProjectId}}" }) { archivedAt } }
            """);
        Assert.Equal(archivedAt, again.GetProperty("data").GetProperty("archiveProject").GetProperty("archivedAt").GetString());

        var restored = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { restoreProject(input: { projectId: "{{project.ProjectId}}" }) { id isArchived archivedAt role } }
            """);

        var restoredProject = restored.GetProperty("data").GetProperty("restoreProject");
        Assert.False(restoredProject.GetProperty("isArchived").GetBoolean());
        Assert.Equal(JsonValueKind.Null, restoredProject.GetProperty("archivedAt").ValueKind);
        var active = Assert.Single((await SendGraphQLAsync("query { projects { id isArchived archivedAt } }", writer))
            .GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(project.ProjectId.ToString(), active.GetProperty("id").GetString());
        Assert.False(active.GetProperty("isArchived").GetBoolean());
        Assert.Empty((await SendGraphQLAsync(archivedList, writer)).GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal(2, (await SendGraphQLAsync("query { tasks { id } }", writer)).GetProperty("data").GetProperty("tasks").GetArrayLength());
        var created = await SendGraphQLAsync(AccessQuery("createTask", project, taskId, taskId, sprintId), writer);
        Assert.False(created.TryGetProperty("errors", out var createErrors), createErrors.ToString());
    }

    [Theory]
    [InlineData("createTask")]
    [InlineData("moveTask")]
    [InlineData("updateTask")]
    [InlineData("addTaskDependency")]
    [InlineData("assignTask")]
    [InlineData("unassignTask")]
    [InlineData("rankTask")]
    [InlineData("deleteSubtask")]
    [InlineData("addTasksToSprint")]
    [InlineData("removeTasksFromSprint")]
    [InlineData("addTaskComment")]
    [InlineData("createBoard")]
    [InlineData("addProjectMember")]
    [InlineData("createSprint")]
    [InlineData("startSprint")]
    [InlineData("closeSprint")]
    [InlineData("deleteSprint")]
    [InlineData("setWorkloadThreshold")]
    public async Task Every_change_to_an_archived_project_comes_back_with_PROJECT_ARCHIVED_and_changes_nothing(string operation)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        await using (var db = database.CreateDbContext())
            await TestData.ArchiveProjectAsync(db, project.ProjectId);
        var archivedAt = await SavedArchivedAtAsync(project);

        var json = await PostGraphQLAsMemberAsync(project, AccessQuery(operation, project, taskId, otherTaskId, sprintId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("PROJECT_ARCHIVED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        await AssertTasksUnchangedAsync(project);
        await AssertMembersBoardsAndSprintsUnchangedAsync(project);
        Assert.NotNull(await SavedSprintStateAsync(sprintId));
        Assert.Equal(archivedAt, await SavedArchivedAtAsync(project));
    }

    [Theory]
    [InlineData("createTask")]
    [InlineData("moveTask")]
    [InlineData("updateTask")]
    [InlineData("addTaskDependency")]
    [InlineData("assignTask")]
    [InlineData("unassignTask")]
    [InlineData("rankTask")]
    [InlineData("deleteSubtask")]
    [InlineData("addTasksToSprint")]
    [InlineData("removeTasksFromSprint")]
    [InlineData("addTaskComment")]
    public async Task A_writer_cannot_change_the_tasks_of_an_archived_project(string operation)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid writerId;
        await using (var db = database.CreateDbContext())
        {
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
            await TestData.ArchiveProjectAsync(db, project.ProjectId);
        }

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(writerId));

        Assert.Equal("PROJECT_ARCHIVED", ErrorCode(json));
        await AssertTasksUnchangedAsync(project);
    }

    [Fact]
    public async Task A_reader_who_tries_to_change_an_archived_project_gets_AUTH_NOT_AUTHORIZED_first()
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid readerId;
        await using (var db = database.CreateDbContext())
        {
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
            await TestData.ArchiveProjectAsync(db, project.ProjectId);
        }

        var json = await SendGraphQLAsync(AccessQuery("createTask", project, taskId, otherTaskId, sprintId), TokenFor(readerId));

        Assert.Equal("AUTH_NOT_AUTHORIZED", ErrorCode(json));
        await AssertTasksUnchangedAsync(project);
    }

    [Theory]
    [InlineData("tasks")]
    [InlineData("board")]
    [InlineData("backlog")]
    [InlineData("schedule")]
    [InlineData("taskComments")]
    [InlineData("projectSummary")]
    [InlineData("taskHistory")]
    public async Task Members_can_still_read_an_archived_project(string operation)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid readerId;
        await using (var db = database.CreateDbContext())
        {
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
            await TestData.ArchiveProjectAsync(db, project.ProjectId);
        }

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(readerId));

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
    }

    [Fact]
    public async Task The_owner_can_still_read_the_workload_of_an_archived_project()
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        await using (var db = database.CreateDbContext())
            await TestData.ArchiveProjectAsync(db, project.ProjectId);

        var json = await PostGraphQLAsMemberAsync(project, AccessQuery("workload", project, taskId, otherTaskId, sprintId));

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
    }

    [Fact]
    public async Task Members_can_still_be_removed_from_an_archived_project_and_lose_access_to_it()
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid writerId;
        await using (var db = database.CreateDbContext())
        {
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
            await TestData.ArchiveProjectAsync(db, project.ProjectId);
        }

        var removed = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{writerId}}" }) { userId } }
            """);

        Assert.False(removed.TryGetProperty("errors", out var errors), errors.ToString());
        var writer = TokenFor(writerId);
        Assert.Empty((await SendGraphQLAsync("query { projects(archived: true) { id } }", writer)).GetProperty("data").GetProperty("projects").EnumerateArray());
        Assert.Equal("NOT_FOUND", ErrorCode(await SendGraphQLAsync(AccessQuery("board", project, taskId, otherTaskId, sprintId), writer)));
        Assert.NotNull(await SavedArchivedAtAsync(project));
    }

    [Theory]
    [InlineData("archiveProject", ProjectRole.Writer, "Only the owner of the project can archive it.")]
    [InlineData("archiveProject", ProjectRole.Reader, "Only the owner of the project can archive it.")]
    [InlineData("restoreProject", ProjectRole.Writer, "Only the owner of the project can restore it.")]
    [InlineData("restoreProject", ProjectRole.Reader, "Only the owner of the project can restore it.")]
    public async Task Archiving_and_restoring_by_a_writer_or_reader_come_back_with_AUTH_NOT_AUTHORIZED_and_change_nothing(
        string operation, ProjectRole role, string message)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid memberId;
        await using (var db = database.CreateDbContext())
        {
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);
            if (operation == "restoreProject")
                await TestData.ArchiveProjectAsync(db, project.ProjectId);
        }
        var before = await SavedArchivedAtAsync(project);

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(memberId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        Assert.Equal(before, await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task Tasks_without_a_board_lists_only_the_tasks_of_the_users_projects()
    {
        TestProject mine, theirs;
        await using (var db = database.CreateDbContext())
        {
            mine = await TestData.CreateProjectAsync(db);
            theirs = await TestData.CreateProjectAsync(db);
        }
        var (_, myTask) = await CreateTaskThroughTheApiAsync(mine.BoardId, "Mine");
        await CreateTaskThroughTheApiAsync(theirs.BoardId, "Theirs");

        var json = await PostGraphQLAsMemberAsync(mine, "query { tasks { readableId title } }");

        var task = Assert.Single(json.GetProperty("data").GetProperty("tasks").EnumerateArray());
        Assert.Equal(myTask, task.GetProperty("readableId").GetString());
    }

    [Fact]
    public async Task Tasks_without_a_board_stops_listing_the_tasks_of_a_project_the_user_was_removed_from()
    {
        TestProject kept, left;
        Guid userId;
        await using (var db = database.CreateDbContext())
        {
            kept = await TestData.CreateProjectAsync(db);
            left = await TestData.CreateProjectAsync(db);
            userId = await TestData.AddMemberAsync(db, kept.ProjectId, ProjectRole.Writer);
            await TestData.AddMemberAsync(db, left.ProjectId, ProjectRole.Writer, userId);
        }
        var (_, keptTask) = await CreateTaskThroughTheApiAsync(kept.BoardId, "Kept");
        var (_, leftTask) = await CreateTaskThroughTheApiAsync(left.BoardId, "Left");
        var token = TokenFor(userId);
        var before = await SendGraphQLAsync("query { tasks { readableId } }", token);
        Assert.Equal(new[] { keptTask, leftTask }.Order(), ReadableIds(before.GetProperty("data").GetProperty("tasks")).Order());
        var removed = await PostGraphQLAsMemberAsync(left, $$"""
            mutation { removeProjectMember(input: { projectId: "{{left.ProjectId}}", userId: "{{userId}}" }) { userId } }
            """);
        Assert.False(removed.TryGetProperty("errors", out var removeErrors), removeErrors.ToString());

        var json = await SendGraphQLAsync("query { tasks { readableId } }", token);

        Assert.Equal(new[] { keptTask }, ReadableIds(json.GetProperty("data").GetProperty("tasks")));
    }

    [Fact]
    public async Task CreateBoard_returns_the_new_board_with_its_columns_and_it_is_ready_for_tasks()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createBoard(input: { projectId: "{{project.ProjectId}}", name: "  Sprint 2  " }) { id projectId name columns { name category } } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var board = json.GetProperty("data").GetProperty("createBoard");
        var boardId = board.GetProperty("id").GetString();
        Assert.Equal("Sprint 2", board.GetProperty("name").GetString());
        Assert.Equal(project.ProjectId.ToString(), board.GetProperty("projectId").GetString());
        Assert.Equal(
            new[] { "BACKLOG", "TO_DO", "IN_PROGRESS", "DONE" },
            board.GetProperty("columns").EnumerateArray().Select(c => c.GetProperty("category").GetString()));

        var projects = await PostGraphQLAsMemberAsync(project, "query { projects { boards { id name } } }");
        var boards = Assert.Single(projects.GetProperty("data").GetProperty("projects").EnumerateArray()).GetProperty("boards");
        Assert.Equal(new[] { "Board", "Sprint 2" }, boards.EnumerateArray().Select(b => b.GetProperty("name").GetString()));

        var task = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{boardId}}", title: "First on the new board" }) { boardId status } }
            """);
        Assert.Equal(boardId, task.GetProperty("data").GetProperty("createTask").GetProperty("boardId").GetString());
    }

    [Fact]
    public async Task CreateBoard_with_a_name_already_used_in_the_project_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createBoard(input: { projectId: "{{project.ProjectId}}", name: "board" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("A board named 'board' already exists in this project.", error.GetProperty("message").GetString());
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task CreateBoard_by_a_writer_or_reader_comes_back_with_AUTH_NOT_AUTHORIZED(ProjectRole role)
    {
        TestProject project;
        Guid memberId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);
        }

        var json = await SendGraphQLAsync($$"""
            mutation { createBoard(input: { projectId: "{{project.ProjectId}}", name: "Sprint 2" }) { id } }
            """, TokenFor(memberId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Only the owner of the project can create boards.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task CreateBoard_by_a_non_member_comes_back_with_NOT_FOUND()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsync($$"""
            mutation { createBoard(input: { projectId: "{{project.ProjectId}}", name: "Sprint 2" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task CreateSprint_returns_the_planned_sprint_and_the_board_and_projects_list_the_sprints_for_every_member()
    {
        TestProject project;
        Guid readerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
        }
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createSprint(input: { boardId: "{{project.BoardId}}", name: "Sprint 3", durationDays: 7 }) { id } }
            """);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation {
              createSprint(input: { boardId: "{{project.BoardId}}", name: " Sprint 4 ", durationDays: 14 }) {
                id projectId boardId name durationDays startDate endDate status closedAt finishedTasks { id } unfinishedTasks { id }
              }
            }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var sprint = json.GetProperty("data").GetProperty("createSprint");
        Assert.True(Guid.TryParse(sprint.GetProperty("id").GetString(), out _));
        Assert.Equal(project.ProjectId.ToString(), sprint.GetProperty("projectId").GetString());
        Assert.Equal(project.BoardId.ToString(), sprint.GetProperty("boardId").GetString());
        Assert.Equal("Sprint 4", sprint.GetProperty("name").GetString());
        Assert.Equal(14, sprint.GetProperty("durationDays").GetInt32());
        Assert.Equal(JsonValueKind.Null, sprint.GetProperty("startDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, sprint.GetProperty("endDate").ValueKind);
        Assert.Equal("PLANNED", sprint.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, sprint.GetProperty("closedAt").ValueKind);
        Assert.Empty(sprint.GetProperty("finishedTasks").EnumerateArray());
        Assert.Empty(sprint.GetProperty("unfinishedTasks").EnumerateArray());
        var projects = await SendGraphQLAsync("query { projects { id sprints { name durationDays status } } }", TokenFor(readerId));
        var sprints = projects.GetProperty("data").GetProperty("projects").EnumerateArray()
            .Single(p => p.GetProperty("id").GetString() == project.ProjectId.ToString())
            .GetProperty("sprints").EnumerateArray().ToList();
        Assert.Equal(new[] { "Sprint 3", "Sprint 4" }, sprints.Select(s => s.GetProperty("name").GetString()));
        Assert.Equal(new[] { 7, 14 }, sprints.Select(s => s.GetProperty("durationDays").GetInt32()));
        Assert.All(sprints, s => Assert.Equal("PLANNED", s.GetProperty("status").GetString()));
        var board = await SendGraphQLAsync(
            $$"""query { board(id: "{{project.BoardId}}") { sprints { name boardId } } }""", TokenFor(readerId));
        var onBoard = board.GetProperty("data").GetProperty("board").GetProperty("sprints").EnumerateArray().ToList();
        Assert.Equal(new[] { "Sprint 3", "Sprint 4" }, onBoard.Select(s => s.GetProperty("name").GetString()));
        Assert.All(onBoard, s => Assert.Equal(project.BoardId.ToString(), s.GetProperty("boardId").GetString()));
    }

    [Theory]
    [InlineData("Sprint 3", 0, "A sprint must last from 1 to 30 days.")]
    [InlineData("Sprint 3", 31, "A sprint must last from 1 to 30 days.")]
    [InlineData("sprint 1", 14, "A sprint named 'sprint 1' already exists on this board.")]
    [InlineData("   ", 14, "Sprint name cannot be empty or only spaces.")]
    public async Task CreateSprint_that_breaks_a_rule_comes_back_with_BAD_USER_INPUT_and_saves_nothing(
        string name, int durationDays, string message)
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            await TestData.CreateSprintAsync(db, project.ProjectId);
        }

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createSprint(input: { boardId: "{{project.BoardId}}", name: "{{name}}", durationDays: {{durationDays}} }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        await AssertSprintsUnchangedAsync(project);
    }

    [Fact]
    public async Task CloseSprint_saves_the_finished_and_unfinished_work_and_cannot_be_repeated()
    {
        TestProject project;
        Guid sprintId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId, started: true);
        }
        var (doneId, doneReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login API");
        var (openId, openReadableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        var (outsideId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Not planned");
        await using (var db = database.CreateDbContext())
        {
            await TestData.PutInSprintAsync(db, Guid.Parse(doneId), sprintId);
            await TestData.PutInSprintAsync(db, Guid.Parse(openId), sprintId);
        }
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{doneId}}", columnId: "{{project.DoneColumnId}}" }) { id } }
            """);
        var closeSprint = $$"""
            mutation {
              closeSprint(input: { sprintId: "{{sprintId}}" }) {
                id status closedAt
                finishedTasks { readableId status sprintId }
                unfinishedTasks { readableId status sprintId }
              }
            }
            """;

        var json = await PostGraphQLAsMemberAsync(project, closeSprint);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var sprint = json.GetProperty("data").GetProperty("closeSprint");
        Assert.Equal("CLOSED", sprint.GetProperty("status").GetString());
        Assert.True(DateTimeOffset.TryParse(sprint.GetProperty("closedAt").GetString(), out _));
        var finished = Assert.Single(sprint.GetProperty("finishedTasks").EnumerateArray());
        Assert.Equal(doneReadableId, finished.GetProperty("readableId").GetString());
        Assert.Equal("DONE", finished.GetProperty("status").GetString());
        Assert.Equal(sprintId.ToString(), finished.GetProperty("sprintId").GetString());
        var unfinished = Assert.Single(sprint.GetProperty("unfinishedTasks").EnumerateArray());
        Assert.Equal(openReadableId, unfinished.GetProperty("readableId").GetString());
        Assert.Equal("BACKLOG", unfinished.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, unfinished.GetProperty("sprintId").ValueKind);
        var tasks = (await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { id sprintId } }
            """)).GetProperty("data").GetProperty("tasks").EnumerateArray()
            .ToDictionary(t => t.GetProperty("id").GetString()!, t => t.GetProperty("sprintId").GetString());
        Assert.Equal(sprintId.ToString(), tasks[doneId]);
        Assert.Null(tasks[openId]);
        Assert.Null(tasks[outsideId]);
        var projects = await PostGraphQLAsMemberAsync(project,
            "query { projects { sprints { status finishedTasks { readableId } unfinishedTasks { readableId } } } }");
        var listed = Assert.Single(Assert.Single(projects.GetProperty("data").GetProperty("projects").EnumerateArray())
            .GetProperty("sprints").EnumerateArray());
        Assert.Equal("CLOSED", listed.GetProperty("status").GetString());
        Assert.Equal(new[] { doneReadableId }, ReadableIds(listed.GetProperty("finishedTasks")));
        Assert.Equal(new[] { openReadableId }, ReadableIds(listed.GetProperty("unfinishedTasks")));

        var again = await PostGraphQLAsMemberAsync(project, closeSprint);

        var error = Assert.Single(again.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Sprint 'Sprint 1' is already closed.", error.GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("createSprint", ProjectRole.Writer, "Only the owner of the project can create sprints.")]
    [InlineData("createSprint", ProjectRole.Reader, "Only the owner of the project can create sprints.")]
    [InlineData("startSprint", ProjectRole.Writer, "Only the owner of the project can start sprints.")]
    [InlineData("startSprint", ProjectRole.Reader, "Only the owner of the project can start sprints.")]
    [InlineData("closeSprint", ProjectRole.Writer, "Only the owner of the project can close sprints.")]
    [InlineData("closeSprint", ProjectRole.Reader, "Only the owner of the project can close sprints.")]
    [InlineData("deleteSprint", ProjectRole.Writer, "Only the owner of the project can delete sprints.")]
    [InlineData("deleteSprint", ProjectRole.Reader, "Only the owner of the project can delete sprints.")]
    public async Task Managing_sprints_as_a_writer_or_reader_comes_back_with_AUTH_NOT_AUTHORIZED(
        string operation, ProjectRole role, string message)
    {
        var (project, taskId, otherTaskId, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        Guid memberId;
        await using (var db = database.CreateDbContext())
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);

        var json = await SendGraphQLAsync(AccessQuery(operation, project, taskId, otherTaskId, sprintId), TokenFor(memberId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        await AssertSprintsUnchangedAsync(project);
        Assert.NotNull(await SavedSprintStateAsync(sprintId));
    }

    [Fact]
    public async Task StartSprint_makes_a_planned_sprint_active_for_its_days_and_the_board_screen_can_load_its_tasks()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var created = await PostGraphQLAsMemberAsync(project, $$"""
            mutation {
              later: createSprint(input: { boardId: "{{project.BoardId}}", name: "Sprint 2", durationDays: 14 }) { id }
              now: createSprint(input: { boardId: "{{project.BoardId}}", name: "Sprint 1", durationDays: 7 }) { id }
            }
            """);
        Assert.False(created.TryGetProperty("errors", out var createErrors), createErrors.ToString());
        var sprintId = created.GetProperty("data").GetProperty("now").GetProperty("id").GetString();
        var (loginId, login) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        await CreateTaskThroughTheApiAsync(project.BoardId, "Not planned");
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTasksToSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{loginId}}"] }) { id } }
            """);
        var dayBefore = DateTime.UtcNow.Date;

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { startSprint(input: { sprintId: "{{sprintId}}" }) { id status durationDays startDate endDate closedAt tasks { readableId } } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var sprint = json.GetProperty("data").GetProperty("startSprint");
        Assert.Equal(sprintId, sprint.GetProperty("id").GetString());
        Assert.Equal("ACTIVE", sprint.GetProperty("status").GetString());
        Assert.Equal(7, sprint.GetProperty("durationDays").GetInt32());
        var startDate = DateTimeOffset.Parse(sprint.GetProperty("startDate").GetString()!).UtcDateTime;
        var endDate = DateTimeOffset.Parse(sprint.GetProperty("endDate").GetString()!).UtcDateTime;
        Assert.InRange(startDate, dayBefore, DateTime.UtcNow.Date);
        Assert.Equal(startDate.AddDays(6), endDate);
        Assert.Equal(JsonValueKind.Null, sprint.GetProperty("closedAt").ValueKind);
        Assert.Equal(new[] { login }, ReadableIds(sprint.GetProperty("tasks")));
        var board = await PostGraphQLAsMemberAsync(project, $$"""
            query { board(id: "{{project.BoardId}}") { sprints { name status } } }
            """);
        var sprints = board.GetProperty("data").GetProperty("board").GetProperty("sprints").EnumerateArray().ToList();
        Assert.Equal(new[] { "Sprint 1", "Sprint 2" }, sprints.Select(s => s.GetProperty("name").GetString()));
        Assert.Equal(new[] { "ACTIVE", "PLANNED" }, sprints.Select(s => s.GetProperty("status").GetString()));
        var onBoard = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}", where: { sprintId: { eq: "{{sprintId}}" } }) { readableId } }
            """);
        Assert.Equal(new[] { login }, ReadableIds(onBoard.GetProperty("data").GetProperty("tasks")));
    }

    [Theory]
    [InlineData("already started", "Sprint 'Sprint 1' has already started.")]
    [InlineData("closed", "Sprint 'Sprint 1' is closed, so it can't start again.")]
    [InlineData("another active sprint", "Sprint 'Sprint 2' is already active on this board. Close it before you start another one.")]
    public async Task StartSprint_that_breaks_a_rule_comes_back_with_BAD_USER_INPUT_and_changes_nothing(string rule, string message)
    {
        TestProject project;
        Guid sprintId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId, started: rule != "another active sprint");
            if (rule == "another active sprint")
                await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 2", started: true);
        }
        if (rule == "closed")
            await PostGraphQLAsMemberAsync(project, $$"""mutation { closeSprint(input: { sprintId: "{{sprintId}}" }) { id } }""");
        var before = await SavedSprintStateAsync(sprintId);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { startSprint(input: { sprintId: "{{sprintId}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        Assert.Equal(before, await SavedSprintStateAsync(sprintId));
    }

    [Fact]
    public async Task CloseSprint_on_a_planned_sprint_comes_back_with_BAD_USER_INPUT_and_changes_nothing()
    {
        var (project, taskId, _, sprintId) = await GivenProjectWithTasksAndSprintAsync();
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTasksToSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{taskId}}"] }) { id } }
            """);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { closeSprint(input: { sprintId: "{{sprintId}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Sprint 'Sprint 1' hasn't started yet, so it can't be closed. Start it or delete it.", error.GetProperty("message").GetString());
        await AssertSprintsUnchangedAsync(project);
        await using var db = database.CreateDbContext();
        Assert.Equal(sprintId, await db.Set<TaskItem>().Where(t => t.Id == Guid.Parse(taskId)).Select(t => t.SprintId).SingleAsync());
    }

    [Fact]
    public async Task DeleteSprint_sends_its_tasks_back_to_the_backlog_and_the_sprint_is_gone()
    {
        TestProject project;
        Guid sprintId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId, started: true);
        }
        var (loginId, login) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        var (signupId, signup) = await CreateTaskThroughTheApiAsync(project.BoardId, "Signup page");
        var (_, later) = await CreateTaskThroughTheApiAsync(project.BoardId, "Later");
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTasksToSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{signupId}}", "{{loginId}}"] }) { id } }
            """);
        var deleteSprint = $$"""
            mutation { deleteSprint(input: { sprintId: "{{sprintId}}" }) { deletedSprintId tasksMovedToBacklog { readableId sprintId } } }
            """;

        var json = await PostGraphQLAsMemberAsync(project, deleteSprint);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var deleted = json.GetProperty("data").GetProperty("deleteSprint");
        Assert.Equal(sprintId.ToString(), deleted.GetProperty("deletedSprintId").GetString());
        Assert.Equal(new[] { login, signup }, ReadableIds(deleted.GetProperty("tasksMovedToBacklog")));
        Assert.All(deleted.GetProperty("tasksMovedToBacklog").EnumerateArray(),
            t => Assert.Equal(JsonValueKind.Null, t.GetProperty("sprintId").ValueKind));
        var backlog = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", where: { boardId: { eq: "{{project.BoardId}}" }, sprintId: { eq: null } }) { items { readableId } } }
            """);
        Assert.Equal(new[] { login, signup, later }, ReadableIds(backlog.GetProperty("data").GetProperty("backlog").GetProperty("items")));
        var board = await PostGraphQLAsMemberAsync(project, $$"""
            query { board(id: "{{project.BoardId}}") { sprints { id } } }
            """);
        Assert.Empty(board.GetProperty("data").GetProperty("board").GetProperty("sprints").EnumerateArray());

        var again = await PostGraphQLAsMemberAsync(project, deleteSprint);

        var error = Assert.Single(again.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal($"Sprint '{sprintId}' was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task DeleteSprint_on_a_closed_sprint_comes_back_with_BAD_USER_INPUT_and_keeps_it()
    {
        TestProject project;
        Guid sprintId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId, started: true);
        }
        await PostGraphQLAsMemberAsync(project, $$"""mutation { closeSprint(input: { sprintId: "{{sprintId}}" }) { id } }""");
        var before = await SavedSprintStateAsync(sprintId);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { deleteSprint(input: { sprintId: "{{sprintId}}" }) { deletedSprintId } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Sprint 'Sprint 1' is closed, so it can't be deleted. A closed sprint keeps its results.", error.GetProperty("message").GetString());
        Assert.Equal(before, await SavedSprintStateAsync(sprintId));
    }

    [Fact]
    public async Task Planning_a_sprint_lists_its_tasks_and_totals_their_saved_story_points()
    {
        TestProject project;
        Guid sprintId;
        Guid readerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
        }
        var (loginId, login) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        var (signupId, signup) = await CreateTaskThroughTheApiAsync(project.BoardId, "Signup page");
        var (laterId, later) = await CreateTaskThroughTheApiAsync(project.BoardId, "Later");
        foreach (var (id, points) in new[] { (loginId, 5), (signupId, 3), (laterId, 8) })
        {
            var updated = await PostGraphQLAsMemberAsync(project, $$"""
                mutation { updateTask(input: { taskId: "{{id}}", storyPoints: {{points}} }) { storyPoints } }
                """);
            Assert.Equal(points, updated.GetProperty("data").GetProperty("updateTask").GetProperty("storyPoints").GetInt32());
        }

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation {
              addTasksToSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{signupId}}", "{{loginId}}"] }) {
                id status totalStoryPoints tasks { readableId storyPoints sprintId }
              }
            }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var sprint = json.GetProperty("data").GetProperty("addTasksToSprint");
        Assert.Equal(sprintId.ToString(), sprint.GetProperty("id").GetString());
        Assert.Equal("PLANNED", sprint.GetProperty("status").GetString());
        Assert.Equal(8, sprint.GetProperty("totalStoryPoints").GetInt32());
        Assert.Equal(new[] { login, signup }, ReadableIds(sprint.GetProperty("tasks")));
        Assert.All(sprint.GetProperty("tasks").EnumerateArray(),
            t => Assert.Equal(sprintId.ToString(), t.GetProperty("sprintId").GetString()));
        var projects = await SendGraphQLAsync(
            "query { projects { sprints { totalStoryPoints tasks { readableId } } } }", TokenFor(readerId));
        var listed = Assert.Single(Assert.Single(projects.GetProperty("data").GetProperty("projects").EnumerateArray())
            .GetProperty("sprints").EnumerateArray());
        Assert.Equal(8, listed.GetProperty("totalStoryPoints").GetInt32());
        Assert.Equal(new[] { login, signup }, ReadableIds(listed.GetProperty("tasks")));
        var notPlanned = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", where: { boardId: { eq: "{{project.BoardId}}" }, sprintId: { eq: null } }) { items { readableId } } }
            """);
        Assert.Equal(new[] { later }, ReadableIds(notPlanned.GetProperty("data").GetProperty("backlog").GetProperty("items")));
        var planned = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", where: { sprintId: { eq: "{{sprintId}}" } }) { items { readableId } } }
            """);
        Assert.Equal(new[] { login, signup }, ReadableIds(planned.GetProperty("data").GetProperty("backlog").GetProperty("items")));

        var removed = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeTasksFromSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{signupId}}"] }) { totalStoryPoints tasks { readableId } } }
            """);

        Assert.False(removed.TryGetProperty("errors", out var removeErrors), removeErrors.ToString());
        var after = removed.GetProperty("data").GetProperty("removeTasksFromSprint");
        Assert.Equal(5, after.GetProperty("totalStoryPoints").GetInt32());
        Assert.Equal(new[] { login }, ReadableIds(after.GetProperty("tasks")));
    }

    [Theory]
    [InlineData("task on another board")]
    [InlineData("task in another open sprint")]
    [InlineData("closed sprint")]
    [InlineData("no tasks")]
    public async Task AddTasksToSprint_that_breaks_a_rule_comes_back_with_BAD_USER_INPUT_and_saves_nothing(string rule)
    {
        TestProject project;
        Guid sprintId;
        Guid otherSprintId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId);
            otherSprintId = await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 2");
        }
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        var (storyId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Story");
        var (elsewhereId, elsewhere) = await CreateTaskThroughTheApiAsync(otherBoardId, "Elsewhere");
        var (takenId, taken) = await CreateTaskThroughTheApiAsync(project.BoardId, "Taken");
        var setup = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTasksToSprint(input: { sprintId: "{{otherSprintId}}", taskIds: ["{{takenId}}"] }) { id } }
            """);
        Assert.False(setup.TryGetProperty("errors", out var setupErrors), setupErrors.ToString());
        if (rule == "closed sprint")
        {
            var closed = await PostGraphQLAsMemberAsync(project, $$"""
                mutation {
                  started: startSprint(input: { sprintId: "{{sprintId}}" }) { id }
                  closed: closeSprint(input: { sprintId: "{{sprintId}}" }) { id }
                }
                """);
            Assert.False(closed.TryGetProperty("errors", out var closeErrors), closeErrors.ToString());
        }
        var (taskIds, message) = rule switch
        {
            "task on another board" => ($"\"{storyId}\", \"{elsewhereId}\"",
                $"{elsewhere} is on another board. A sprint can only have tasks of its own board."),
            "task in another open sprint" => ($"\"{storyId}\", \"{takenId}\"",
                $"{taken} is already in sprint 'Sprint 2'. Remove it from that sprint first."),
            "closed sprint" => ($"\"{storyId}\"", "Sprint 'Sprint 1' is closed, so its tasks can't change."),
            _ => ("", "Choose at least one task.")
        };

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTasksToSprint(input: { sprintId: "{{sprintId}}", taskIds: [{{taskIds}}] }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        var sprints = (await PostGraphQLAsMemberAsync(project, "query { tasks { id sprintId } }"))
            .GetProperty("data").GetProperty("tasks").EnumerateArray()
            .ToDictionary(t => t.GetProperty("id").GetString()!, t => t.GetProperty("sprintId").GetString());
        Assert.Null(sprints[storyId]);
        Assert.Null(sprints[elsewhereId]);
        Assert.Equal(otherSprintId.ToString(), sprints[takenId]);
    }

    [Fact]
    public async Task AddTaskComment_saves_the_author_and_time_and_every_member_reads_the_comments_oldest_first_in_pages()
    {
        TestProject project;
        (Guid Id, string Email) writer;
        Guid readerId;
        string ownerEmail;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writer = await TestData.CreateAccountAsync(db);
            await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer, writer.Id);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
            ownerEmail = await db.Users.Where(u => u.Id == project.MemberId).Select(u => u.Email!).SingleAsync();
        }
        var (taskId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        var before = DateTimeOffset.UtcNow;

        var posted = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTaskComment(input: { taskId: "{{taskId}}", body: "  Can we use the new logo?  " }) { id taskId body createdAt author { id email } } }
            """);
        var reply = await SendGraphQLAsync($$"""
            mutation { addTaskComment(input: { taskId: "{{taskId}}", body: "Yes, it is in Figma." }) { id } }
            """, TokenFor(writer.Id));

        Assert.False(posted.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.False(reply.TryGetProperty("errors", out var replyErrors), replyErrors.ToString());
        var comment = posted.GetProperty("data").GetProperty("addTaskComment");
        Assert.Equal(taskId, comment.GetProperty("taskId").GetString());
        Assert.Equal("Can we use the new logo?", comment.GetProperty("body").GetString());
        Assert.Equal(project.MemberId.ToString(), comment.GetProperty("author").GetProperty("id").GetString());
        Assert.Equal(ownerEmail, comment.GetProperty("author").GetProperty("email").GetString());
        var createdAt = DateTimeOffset.Parse(comment.GetProperty("createdAt").GetString()!);
        Assert.InRange(createdAt, before.AddSeconds(-5), DateTimeOffset.UtcNow.AddSeconds(5));

        var first = await SendGraphQLAsync($$"""
            query { taskComments(taskId: "{{taskId}}", pageSize: 1) { totalCount page pageSize totalPages hasNextPage hasPreviousPage items { id body createdAt author { email } } } }
            """, TokenFor(readerId));
        var second = await SendGraphQLAsync($$"""
            query { taskComments(taskId: "{{taskId}}", page: 2, pageSize: 1) { hasNextPage hasPreviousPage items { id body author { email } } } }
            """, TokenFor(readerId));

        Assert.False(first.TryGetProperty("errors", out var readErrors), readErrors.ToString());
        var firstPage = first.GetProperty("data").GetProperty("taskComments");
        Assert.Equal(2, firstPage.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, firstPage.GetProperty("page").GetInt32());
        Assert.Equal(1, firstPage.GetProperty("pageSize").GetInt32());
        Assert.Equal(2, firstPage.GetProperty("totalPages").GetInt32());
        Assert.True(firstPage.GetProperty("hasNextPage").GetBoolean());
        Assert.False(firstPage.GetProperty("hasPreviousPage").GetBoolean());
        var oldest = Assert.Single(firstPage.GetProperty("items").EnumerateArray());
        Assert.Equal(comment.GetProperty("id").GetString(), oldest.GetProperty("id").GetString());
        Assert.Equal(comment.GetProperty("createdAt").GetString(), oldest.GetProperty("createdAt").GetString());
        Assert.Equal(ownerEmail, oldest.GetProperty("author").GetProperty("email").GetString());
        var secondPage = second.GetProperty("data").GetProperty("taskComments");
        Assert.False(secondPage.GetProperty("hasNextPage").GetBoolean());
        Assert.True(secondPage.GetProperty("hasPreviousPage").GetBoolean());
        var newest = Assert.Single(secondPage.GetProperty("items").EnumerateArray());
        Assert.Equal("Yes, it is in Figma.", newest.GetProperty("body").GetString());
        Assert.Equal(writer.Email, newest.GetProperty("author").GetProperty("email").GetString());
    }

    [Theory]
    [InlineData("only spaces", "Comment cannot be empty or only spaces.")]
    [InlineData("too long", "Comment cannot be longer than 10000 characters.")]
    public async Task AddTaskComment_that_breaks_a_rule_comes_back_with_BAD_USER_INPUT_and_saves_nothing(string rule, string message)
    {
        var (project, taskId, _, _) = await GivenProjectWithTasksAndSprintAsync();
        var body = rule == "only spaces" ? "   \\n  " : new string('x', TaskComment.BodyMaxLength + 1);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { addTaskComment(input: { taskId: "{{taskId}}", body: "{{body}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(message, error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        await AssertTasksUnchangedAsync(project);
    }

    [Fact]
    public async Task TaskComments_with_a_page_size_over_100_comes_back_with_BAD_USER_INPUT()
    {
        var (project, taskId, _, _) = await GivenProjectWithTasksAndSprintAsync();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { taskComments(taskId: "{{taskId}}", pageSize: 101) { totalCount } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Page size must be between 1 and 100.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task TaskHistory_shows_every_member_who_changed_which_field_and_when_newest_first()
    {
        TestProject project;
        (Guid Id, string Email) writer;
        Guid readerId;
        string ownerEmail;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writer = await TestData.CreateAccountAsync(db);
            await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer, writer.Id);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
            ownerEmail = await db.Users.Where(u => u.Id == project.MemberId).Select(u => u.Email!).SingleAsync();
        }
        var (taskId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        var before = DateTimeOffset.UtcNow;

        var edited = await SendGraphQLAsync($$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", title: "Login form", priority: HIGH, dueDate: "2026-12-05T15:30:00+02:00" }) { id } }
            """, TokenFor(writer.Id));
        var moved = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{taskId}}", columnId: "{{project.InProgressColumnId}}" }) { status } }
            """);
        var assigned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{writer.Id}}" }) { id } }
            """);
        var unassigned = await SendGraphQLAsync($$"""
            mutation { unassignTask(input: { taskId: "{{taskId}}", userId: "{{writer.Id}}" }) { id } }
            """, TokenFor(writer.Id));
        Assert.All(new[] { edited, moved, assigned, unassigned }, j => Assert.False(j.TryGetProperty("errors", out var e), e.ToString()));

        var json = await SendGraphQLAsync($$"""
            query { taskHistory(taskId: "{{taskId}}") { totalCount page pageSize totalPages hasNextPage hasPreviousPage items { id taskId createdAt actor { id email } changes { field oldValue newValue assignee { id email } } } } }
            """, TokenFor(readerId));

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var page = json.GetProperty("data").GetProperty("taskHistory");
        Assert.Equal(4, page.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, page.GetProperty("page").GetInt32());
        Assert.Equal(20, page.GetProperty("pageSize").GetInt32());
        Assert.Equal(1, page.GetProperty("totalPages").GetInt32());
        Assert.False(page.GetProperty("hasNextPage").GetBoolean());
        Assert.False(page.GetProperty("hasPreviousPage").GetBoolean());
        var items = page.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(
            new[] { writer.Email, ownerEmail, ownerEmail, writer.Email },
            items.Select(i => i.GetProperty("actor").GetProperty("email").GetString()));
        Assert.All(items, i => Assert.Equal(taskId, i.GetProperty("taskId").GetString()));
        Assert.All(items, i => Assert.InRange(
            DateTimeOffset.Parse(i.GetProperty("createdAt").GetString()!), before.AddSeconds(-5), DateTimeOffset.UtcNow.AddSeconds(5)));
        Assert.Equal(
            new[]
            {
                new[] { $"ASSIGNEE_REMOVED|||{writer.Email}" },
                new[] { $"ASSIGNEE_ADDED|||{writer.Email}" },
                new[] { "STATUS|BACKLOG|IN_PROGRESS|" },
                new[] { "TITLE|Login page|Login form|", "PRIORITY||HIGH|", "DUE_DATE||2026-12-05|" }
            },
            items.Select(i => i.GetProperty("changes").EnumerateArray().Select(DescribeChange).ToArray()));
        Assert.Equal(
            moved.GetProperty("data").GetProperty("moveTask").GetProperty("status").GetString(),
            items[2].GetProperty("changes")[0].GetProperty("newValue").GetString());
    }

    [Fact]
    public async Task No_mutation_can_change_or_delete_the_task_history()
    {
        var executor = await _factory.Services.GetRequiredService<IRequestExecutorProvider>().GetExecutorAsync();

        var mutations = executor.Schema.MutationType!.Fields.Select(f => f.Name).ToList();

        Assert.Contains("updateTask", mutations);
        Assert.DoesNotContain(mutations, m => m.Contains("history", StringComparison.OrdinalIgnoreCase));
    }

    private static string DescribeChange(JsonElement change)
    {
        var assignee = change.GetProperty("assignee");
        var email = assignee.ValueKind == JsonValueKind.Null ? null : assignee.GetProperty("email").GetString();
        return $"{change.GetProperty("field").GetString()}|{change.GetProperty("oldValue").GetString()}|{change.GetProperty("newValue").GetString()}|{email}";
    }

    [Fact]
    public async Task ProjectSummary_counts_the_same_tasks_as_the_backlog_and_the_board_and_follows_moveTask()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (parentId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        await CreateTaskThroughTheApiAsync(project.BoardId, "Login tests", parentId);
        await CreateTaskThroughTheApiAsync(project.BoardId, "Write docs");
        var moved = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{parentId}}", columnId: "{{project.InProgressColumnId}}" }) { status } }
            """);
        Assert.False(moved.TryGetProperty("errors", out var moveErrors), moveErrors.ToString());

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query {
              projectSummary(projectId: "{{project.ProjectId}}") { projectId totalCount subtaskCount statuses { status count subtaskCount percent } }
              backlog(projectId: "{{project.ProjectId}}", pageSize: 1) { totalCount items { title } }
              inProgress: backlog(projectId: "{{project.ProjectId}}", where: { status: { eq: IN_PROGRESS } }) { totalCount }
              tasks(boardId: "{{project.BoardId}}") { status }
            }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var data = json.GetProperty("data");
        var summary = data.GetProperty("projectSummary");
        Assert.Equal(project.ProjectId.ToString(), summary.GetProperty("projectId").GetString());
        Assert.Equal(3, summary.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, summary.GetProperty("subtaskCount").GetInt32());
        Assert.Equal(data.GetProperty("backlog").GetProperty("totalCount").GetInt32(), summary.GetProperty("totalCount").GetInt32());
        Assert.Single(data.GetProperty("backlog").GetProperty("items").EnumerateArray());
        var statuses = summary.GetProperty("statuses").EnumerateArray().ToList();
        Assert.Equal(
            new[] { "BACKLOG", "TO_DO", "IN_PROGRESS", "DONE", "CANCELLED" },
            statuses.Select(s => s.GetProperty("status").GetString()));
        Assert.Equal(new[] { 2, 0, 1, 0, 0 }, statuses.Select(s => s.GetProperty("count").GetInt32()));
        Assert.Equal(new[] { 1, 0, 0, 0, 0 }, statuses.Select(s => s.GetProperty("subtaskCount").GetInt32()));
        Assert.Equal(new[] { 66.67, 0, 33.33, 0, 0 }, statuses.Select(s => s.GetProperty("percent").GetDouble()));
        Assert.Equal(data.GetProperty("inProgress").GetProperty("totalCount").GetInt32(), statuses[2].GetProperty("count").GetInt32());
        var boardStatuses = data.GetProperty("tasks").EnumerateArray().Select(t => t.GetProperty("status").GetString()).ToList();
        Assert.All(statuses, s => Assert.Equal(
            boardStatuses.Count(b => b == s.GetProperty("status").GetString()),
            s.GetProperty("count").GetInt32()));
    }

    [Fact]
    public async Task ProjectSummary_forecast_estimates_from_saved_due_dates_warns_about_conflicts_and_follows_changes()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (designId, designKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "Design");
        var (buildId, buildKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "Build");
        var planned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation {
              design: updateTask(input: { taskId: "{{designId}}", startDate: "2026-12-01T00:00:00Z", dueDate: "2026-12-12T00:00:00Z" }) { id }
              build: updateTask(input: { taskId: "{{buildId}}", startDate: "2026-12-10T00:00:00Z", dueDate: "2026-12-16T00:00:00Z" }) { id }
            }
            """);
        Assert.False(planned.TryGetProperty("errors", out var planErrors), planErrors.ToString());
        var linked = await AddTaskDependencyAsync(project, designId, buildId);
        Assert.False(linked.TryGetProperty("errors", out var linkErrors), linkErrors.ToString());

        var forecast = await ForecastOfAsync(project);

        Assert.Equal("CALCULATED", forecast.GetProperty("status").GetString());
        Assert.Equal("2026-12-16T00:00:00Z", forecast.GetProperty("plannedFinishDate").GetString());
        Assert.Equal(buildKey, forecast.GetProperty("finishTask").GetProperty("readableId").GetString());
        Assert.Equal(2, forecast.GetProperty("remainingTaskCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, forecast.GetProperty("incompleteReason").ValueKind);
        Assert.Equal(new[] { "DEPENDENCY_CONFLICTS" }, Codes(forecast.GetProperty("warnings")));
        Assert.Equal(0, forecast.GetProperty("missingDueDateCount").GetInt32());
        Assert.Equal(0, forecast.GetProperty("overdueCount").GetInt32());
        var conflict = Assert.Single(forecast.GetProperty("dependencyConflicts").EnumerateArray());
        Assert.Equal(designKey, conflict.GetProperty("blockingTask").GetProperty("readableId").GetString());
        Assert.Equal(buildKey, conflict.GetProperty("blockedTask").GetProperty("readableId").GetString());
        Assert.Equal(("2026-12-10T00:00:00Z", "2026-12-16T00:00:00Z"), Dates(conflict.GetProperty("blockedTask")));
        Assert.Equal(3, conflict.GetProperty("overlapDays").GetInt32());

        var (qaId, qaKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "QA");
        var incomplete = await ForecastOfAsync(project);

        Assert.Equal("INCOMPLETE", incomplete.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, incomplete.GetProperty("plannedFinishDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, incomplete.GetProperty("finishTask").ValueKind);
        Assert.Equal("MISSING_DUE_DATE", incomplete.GetProperty("incompleteReason").GetString());
        Assert.Equal(1, incomplete.GetProperty("missingDueDateCount").GetInt32());
        Assert.Equal(new[] { qaKey }, ReadableIds(incomplete.GetProperty("missingDueDateTasks")));
        Assert.Equal(new[] { "DEPENDENCY_CONFLICTS" }, Codes(incomplete.GetProperty("warnings")));

        var dueOnly = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{qaId}}", dueDate: "2026-12-03T00:00:00Z" }) { id } }
            """);
        Assert.False(dueOnly.TryGetProperty("errors", out var dateErrors), dateErrors.ToString());
        var complete = await ForecastOfAsync(project);

        Assert.Equal("CALCULATED", complete.GetProperty("status").GetString());
        Assert.Equal("2026-12-16T00:00:00Z", complete.GetProperty("plannedFinishDate").GetString());
        Assert.Equal(new[] { "OVERDUE_TASKS", "DEPENDENCY_CONFLICTS" }, Codes(complete.GetProperty("warnings")));
        Assert.Equal(1, complete.GetProperty("overdueCount").GetInt32());
        Assert.Equal(new[] { qaKey }, ReadableIds(complete.GetProperty("overdueTasks")));

        var later = await ForecastOfAsync(project, "2026-12-20T00:00:00Z");

        Assert.Equal("2026-12-16T00:00:00Z", later.GetProperty("plannedFinishDate").GetString());
        Assert.Equal(new[] { "PLANNED_FINISH_IN_PAST", "OVERDUE_TASKS", "DEPENDENCY_CONFLICTS" }, Codes(later.GetProperty("warnings")));
        Assert.Equal(3, later.GetProperty("overdueCount").GetInt32());
    }

    [Fact]
    public async Task ProjectSummary_forecast_counts_only_the_overlapping_days_of_a_blocked_task_inside_its_blockers_dates()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var (blockingId, blockingKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "Long blocker");
        var (blockedId, blockedKey) = await CreateTaskThroughTheApiAsync(project.BoardId, "Short blocked task");
        var planned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation {
              blocking: updateTask(input: { taskId: "{{blockingId}}", startDate: "2026-12-01T00:00:00Z", dueDate: "2026-12-20T00:00:00Z" }) { id }
              blocked: updateTask(input: { taskId: "{{blockedId}}", startDate: "2026-12-10T00:00:00Z", dueDate: "2026-12-12T00:00:00Z" }) { id }
            }
            """);
        Assert.False(planned.TryGetProperty("errors", out var planErrors), planErrors.ToString());
        var linked = await AddTaskDependencyAsync(project, blockingId, blockedId);
        Assert.False(linked.TryGetProperty("errors", out var linkErrors), linkErrors.ToString());

        var forecast = await ForecastOfAsync(project);

        Assert.Equal("2026-12-20T00:00:00Z", forecast.GetProperty("plannedFinishDate").GetString());
        var conflict = Assert.Single(forecast.GetProperty("dependencyConflicts").EnumerateArray());
        Assert.Equal(blockingKey, conflict.GetProperty("blockingTask").GetProperty("readableId").GetString());
        Assert.Equal(blockedKey, conflict.GetProperty("blockedTask").GetProperty("readableId").GetString());
        Assert.Equal(3, conflict.GetProperty("overlapDays").GetInt32());
    }

    [Fact]
    public async Task ProjectSummary_forecast_of_a_project_without_remaining_work_has_no_estimate()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var forecast = await ForecastOfAsync(project);

        Assert.Equal("NO_REMAINING_WORK", forecast.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, forecast.GetProperty("plannedFinishDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, forecast.GetProperty("incompleteReason").ValueKind);
        Assert.Equal(0, forecast.GetProperty("remainingTaskCount").GetInt32());
        Assert.Empty(forecast.GetProperty("warnings").EnumerateArray());
    }

    [Fact]
    public async Task A_full_project_summary_with_its_forecast_uses_less_than_half_of_the_cost_limit()
    {
        const string query = """
            query Summary($projectId: UUID!, $today: DateTime) {
              projectSummary(projectId: $projectId) {
                totalCount subtaskCount
                statuses { status count subtaskCount percent }
                forecast(today: $today) {
                  status plannedFinishDate remainingTaskCount incompleteReason warnings
                  finishTask { id readableId title dueDate }
                  missingDueDateCount
                  missingDueDateTasks { id readableId title status }
                  overdueCount
                  overdueTasks { id readableId title dueDate status }
                  dependencyConflicts {
                    blockingTask { id readableId title dueDate }
                    blockedTask { id readableId title startDate }
                    overlapDays
                  }
                }
              }
            }
            """;

        var cost = await FieldCostAsync(query, new { projectId = Guid.NewGuid(), today = "2026-12-05T00:00:00Z" });

        Assert.InRange(cost, 1, CostLimit / 2);
    }

    [Fact]
    public async Task ProjectSummary_of_a_project_without_tasks_lists_every_status_with_zero()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { projectSummary(projectId: "{{project.ProjectId}}") { totalCount subtaskCount statuses { status count subtaskCount percent } } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var summary = json.GetProperty("data").GetProperty("projectSummary");
        Assert.Equal(0, summary.GetProperty("totalCount").GetInt32());
        Assert.Equal(0, summary.GetProperty("subtaskCount").GetInt32());
        var statuses = summary.GetProperty("statuses").EnumerateArray().ToList();
        Assert.Equal(5, statuses.Count);
        Assert.All(statuses, s =>
        {
            Assert.Equal(0, s.GetProperty("count").GetInt32());
            Assert.Equal(0, s.GetProperty("subtaskCount").GetInt32());
            Assert.Equal(0, s.GetProperty("percent").GetDouble());
        });
    }

    [Theory]
    [InlineData(101)]
    [InlineData(-1)]
    public async Task UpdateTask_with_story_points_outside_0_to_100_comes_back_with_BAD_USER_INPUT(int storyPoints)
    {
        var (project, taskId, _, _) = await GivenProjectWithTasksAndSprintAsync();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { updateTask(input: { taskId: "{{taskId}}", storyPoints: {{storyPoints}} }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Story points must be between 0 and 100.", error.GetProperty("message").GetString());
        await using var db = database.CreateDbContext();
        Assert.False(await db.Set<TaskItem>().AnyAsync(t => t.ProjectId == project.ProjectId && t.StoryPoints != null));
    }

    [Fact]
    public async Task AssignTask_adds_assignees_and_unassignTask_removes_only_that_one()
    {
        var (project, taskId, _, _) = await GivenProjectWithTasksAndSprintAsync();
        Guid writerId;
        await using (var db = database.CreateDbContext())
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);

        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{project.MemberId}}" }) { id } }
            """);
        var assigned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{writerId}}" }) { id assignees { id userName } } }
            """);

        Assert.False(assigned.TryGetProperty("errors", out var errors), errors.ToString());
        var both = new[] { project.MemberId.ToString(), writerId.ToString() }.Order().ToArray();
        Assert.Equal(both, assigned.GetProperty("data").GetProperty("assignTask").GetProperty("assignees")
            .EnumerateArray().Select(a => a.GetProperty("id").GetString()).Order());
        Assert.Equal(both, (await AssigneeIdsInTasksQueryAsync(project, taskId)).Order());

        var unassigned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { unassignTask(input: { taskId: "{{taskId}}", userId: "{{project.MemberId}}" }) { id assignees { id } } }
            """);

        var remaining = Assert.Single(unassigned.GetProperty("data").GetProperty("unassignTask").GetProperty("assignees").EnumerateArray());
        Assert.Equal(writerId.ToString(), remaining.GetProperty("id").GetString());
        Assert.Equal(new[] { writerId.ToString() }, await AssigneeIdsInTasksQueryAsync(project, taskId));
    }

    [Fact]
    public async Task AssignTask_of_a_user_outside_the_project_comes_back_with_BAD_USER_INPUT()
    {
        var (project, taskId, _, _) = await GivenProjectWithTasksAndSprintAsync();
        (Guid Id, string Email) outsider;
        await using (var db = database.CreateDbContext())
            outsider = await TestData.CreateAccountAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{outsider.Id}}" }) { id } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            $"User '{outsider.Id}' is not a member of project {project.Key}, so they can't be assigned to this task.",
            error.GetProperty("message").GetString());
        Assert.Empty(await AssigneeIdsInTasksQueryAsync(project, taskId));
    }

    [Fact]
    public async Task MoveTask_refuses_to_start_a_blocked_task_and_lists_the_blockers_until_they_are_done()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);
        var a = await CreateTaskThroughTheApiAsync(project.BoardId, "Design the API");
        var b = await CreateTaskThroughTheApiAsync(project.BoardId, "Build the API");
        await AddTaskDependencyAsync(project, a.Id, b.Id);
        var startB = $$"""
            mutation { moveTask(input: { taskId: "{{b.Id}}", columnId: "{{project.InProgressColumnId}}" }) { status } }
            """;

        var refused = await PostGraphQLAsMemberAsync(project, startB);

        var error = Assert.Single(refused.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(
            $"{b.ReadableId} is blocked by this unfinished task: {a.ReadableId} (Design the API). It can't be started until that task is done.",
            error.GetProperty("message").GetString());
        var blocker = Assert.Single(error.GetProperty("extensions").GetProperty("blockers").EnumerateArray());
        Assert.Equal(a.Id, blocker.GetProperty("id").GetString());
        Assert.Equal(a.ReadableId, blocker.GetProperty("readableId").GetString());
        Assert.Equal("Design the API", blocker.GetProperty("title").GetString());
        var statusOfB = await PostGraphQLAsMemberAsync(project, $$"""query { tasks(boardId: "{{project.BoardId}}") { id status } }""");
        Assert.Equal("BACKLOG", statusOfB.GetProperty("data").GetProperty("tasks").EnumerateArray()
            .Single(t => t.GetProperty("id").GetString() == b.Id).GetProperty("status").GetString());

        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{a.Id}}", columnId: "{{project.DoneColumnId}}" }) { status } }
            """);
        var accepted = await PostGraphQLAsMemberAsync(project, startB);

        Assert.False(accepted.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.Equal("IN_PROGRESS", accepted.GetProperty("data").GetProperty("moveTask").GetProperty("status").GetString());
    }

    [Fact]
    public async Task RankTask_changes_the_backlog_order_for_every_member()
    {
        TestProject project;
        Guid readerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
        }
        var a = await CreateTaskThroughTheApiAsync(project.BoardId, "A");
        var b = await CreateTaskThroughTheApiAsync(project.BoardId, "B");
        var c = await CreateTaskThroughTheApiAsync(project.BoardId, "C");

        var toTop = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { rankTask(input: { taskId: "{{c.Id}}" }) { readableId } }
            """);
        var afterB = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { rankTask(input: { taskId: "{{a.Id}}", afterTaskId: "{{b.Id}}" }) { readableId } }
            """);

        Assert.False(toTop.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.False(afterB.TryGetProperty("errors", out errors), errors.ToString());
        Assert.Equal(c.ReadableId, toTop.GetProperty("data").GetProperty("rankTask").GetProperty("readableId").GetString());
        var seenByReader = await SendGraphQLAsync($$"""
            query { backlog(projectId: "{{project.ProjectId}}") { items { title } } }
            """, TokenFor(readerId));
        Assert.Equal(new[] { "C", "B", "A" }, BacklogTitles(seenByReader));
    }

    [Fact]
    public async Task Workload_shows_the_owner_each_members_open_tasks()
    {
        TestProject project;
        Guid writerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
        }
        var first = await CreateTaskThroughTheApiAsync(project.BoardId, "First");
        var second = await CreateTaskThroughTheApiAsync(project.BoardId, "Second");
        var nobodys = await CreateTaskThroughTheApiAsync(project.BoardId, "Nobody's");
        var done = await CreateTaskThroughTheApiAsync(project.BoardId, "Done");
        foreach (var taskId in new[] { first.Id, second.Id, done.Id })
            await PostGraphQLAsMemberAsync(project, $$"""
                mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{writerId}}" }) { id } }
                """);
        await PostGraphQLAsMemberAsync(project, $$"""
            mutation { moveTask(input: { taskId: "{{done.Id}}", columnId: "{{project.DoneColumnId}}" }) { id } }
            """);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query {
              workload(projectId: "{{project.ProjectId}}") {
                averageOpenTasks
                members { userId role openTaskCount openTasks { readableId status } }
                unassigned { readableId }
              }
            }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var workload = json.GetProperty("data").GetProperty("workload");
        var members = workload.GetProperty("members").EnumerateArray().ToList();
        Assert.Equal(new[] { writerId.ToString(), project.MemberId.ToString() }, members.Select(m => m.GetProperty("userId").GetString()));
        Assert.Equal(new[] { 2, 0 }, members.Select(m => m.GetProperty("openTaskCount").GetInt32()));
        Assert.Equal("WRITER", members[0].GetProperty("role").GetString());
        Assert.Equal(new[] { first.ReadableId, second.ReadableId },
            members[0].GetProperty("openTasks").EnumerateArray().Select(t => t.GetProperty("readableId").GetString()));
        Assert.Equal(nobodys.ReadableId,
            Assert.Single(workload.GetProperty("unassigned").EnumerateArray()).GetProperty("readableId").GetString());
        Assert.Equal(1.0, workload.GetProperty("averageOpenTasks").GetDouble());
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Workload_is_refused_to_writers_and_readers(ProjectRole role)
    {
        TestProject project;
        Guid memberId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);
        }

        var json = await SendGraphQLAsync($$"""
            query { workload(projectId: "{{project.ProjectId}}") { averageOpenTasks } }
            """, TokenFor(memberId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Only the owner of the project can see the workload.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
    }

    [Fact]
    public async Task SetWorkloadThreshold_is_saved_and_the_workload_flags_only_members_strictly_above_it()
    {
        TestProject project;
        Guid writerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
        }
        for (var i = 0; i < 3; i++)
            await PostGraphQLAsMemberAsync(project, $$"""
                mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Writer {{i}}", assigneeId: "{{writerId}}" }) { id } }
                """);
        for (var i = 0; i < 2; i++)
            await PostGraphQLAsMemberAsync(project, $$"""
                mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Owner {{i}}", assigneeId: "{{project.MemberId}}" }) { id } }
                """);
        const string fields = "workloadThreshold members { userId openTaskCount isOverloaded }";

        var before = await PostGraphQLAsMemberAsync(project, $$"""query { workload(projectId: "{{project.ProjectId}}") { {{fields}} } }""");
        var lowered = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { setWorkloadThreshold(input: { projectId: "{{project.ProjectId}}", threshold: 2 }) { {{fields}} } }
            """);
        var raised = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { setWorkloadThreshold(input: { projectId: "{{project.ProjectId}}", threshold: 3 }) { {{fields}} } }
            """);
        var after = await PostGraphQLAsMemberAsync(project, $$"""query { workload(projectId: "{{project.ProjectId}}") { {{fields}} } }""");

        Assert.Equal((5, false, false), Warnings(before.GetProperty("data").GetProperty("workload")));
        Assert.Equal((2, true, false), Warnings(lowered.GetProperty("data").GetProperty("setWorkloadThreshold")));
        Assert.Equal((3, false, false), Warnings(raised.GetProperty("data").GetProperty("setWorkloadThreshold")));
        Assert.Equal((3, false, false), Warnings(after.GetProperty("data").GetProperty("workload")));
        Assert.Equal(3, await SavedWorkloadThresholdAsync(project));

        (int Threshold, bool WriterOverloaded, bool OwnerOverloaded) Warnings(JsonElement workload)
        {
            var members = workload.GetProperty("members").EnumerateArray().ToList();
            bool Overloaded(Guid userId) => members
                .Single(m => m.GetProperty("userId").GetString() == userId.ToString())
                .GetProperty("isOverloaded").GetBoolean();
            return (workload.GetProperty("workloadThreshold").GetInt32(), Overloaded(writerId), Overloaded(project.MemberId));
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(101)]
    public async Task SetWorkloadThreshold_outside_1_to_100_comes_back_with_BAD_USER_INPUT_and_saves_nothing(int threshold)
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { setWorkloadThreshold(input: { projectId: "{{project.ProjectId}}", threshold: {{threshold}} }) { workloadThreshold } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Workload threshold must be between 1 and 100 open tasks.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedWorkloadThresholdAsync(project));
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task SetWorkloadThreshold_by_a_writer_or_reader_comes_back_with_AUTH_NOT_AUTHORIZED_and_saves_nothing(ProjectRole role)
    {
        TestProject project;
        Guid memberId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);
        }

        var json = await SendGraphQLAsync($$"""
            mutation { setWorkloadThreshold(input: { projectId: "{{project.ProjectId}}", threshold: 2 }) { workloadThreshold } }
            """, TokenFor(memberId));

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("AUTH_NOT_AUTHORIZED", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Only the owner of the project can change the workload threshold.", error.GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedWorkloadThresholdAsync(project));
    }

    [Fact]
    public async Task AssignTask_and_moveTask_save_notifications_only_for_the_members_they_affect()
    {
        TestProject project;
        Guid writerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
        }
        var blocker = await CreateTaskThroughTheApiAsync(project.BoardId, "API");
        var blocked = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        foreach (var mutation in new[]
        {
            $$"""mutation { assignTask(input: { taskId: "{{blocked.Id}}", userId: "{{writerId}}" }) { id } }""",
            $$"""mutation { assignTask(input: { taskId: "{{blocker.Id}}", userId: "{{project.MemberId}}" }) { id } }""",
            $$"""mutation { addTaskDependency(input: { blockingTaskId: "{{blocker.Id}}", blockedTaskId: "{{blocked.Id}}" }) { blockedTask { id } } }""",
            $$"""mutation { moveTask(input: { taskId: "{{blocker.Id}}", columnId: "{{project.InProgressColumnId}}" }) { id } }""",
            $$"""mutation { moveTask(input: { taskId: "{{blocker.Id}}", columnId: "{{project.DoneColumnId}}" }) { id } }"""
        })
        {
            var json = await PostGraphQLAsMemberAsync(project, mutation);
            Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        }

        await using var check = database.CreateDbContext();
        var saved = await check.notifications
            .Where(n => n.Event.ProjectId == project.ProjectId)
            .OrderBy(n => n.Event.CreatedAt)
            .Select(n => new { n.Event.Type, n.Event.TaskId, n.RecipientId, n.Event.ActorId })
            .ToListAsync();
        Assert.Equal(
            new[]
            {
                new { Type = NotificationType.TaskAssigned, TaskId = Guid.Parse(blocked.Id), RecipientId = writerId, ActorId = (Guid?)project.MemberId },
                new { Type = NotificationType.BlockingTaskDone, TaskId = Guid.Parse(blocker.Id), RecipientId = writerId, ActorId = (Guid?)project.MemberId }
            },
            saved);
    }

    [Fact]
    public async Task Notifications_show_each_member_only_their_own_and_the_task_only_while_they_can_open_it()
    {
        TestProject project;
        Guid writerId;
        string ownerEmail;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
            ownerEmail = await db.Users.Where(u => u.Id == project.MemberId).Select(u => u.Email!).SingleAsync();
        }
        var (taskId, readableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        var assigned = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{writerId}}" }) { id } }
            """);
        Assert.False(assigned.TryGetProperty("errors", out var assignErrors), assignErrors.ToString());
        const string inbox = "query { notifications { totalCount page pageSize totalPages hasNextPage hasPreviousPage items { id type createdAt actor { id email } task { id readableId title projectId boardId } } } }";

        var writerInbox = await SendGraphQLAsync(inbox, TokenFor(writerId));
        var ownerInbox = await SendGraphQLAsync(inbox, TokenFor(project.MemberId));

        Assert.False(writerInbox.TryGetProperty("errors", out var errors), errors.ToString());
        var page = writerInbox.GetProperty("data").GetProperty("notifications");
        Assert.Equal(1, page.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, page.GetProperty("page").GetInt32());
        Assert.Equal(20, page.GetProperty("pageSize").GetInt32());
        Assert.Equal(1, page.GetProperty("totalPages").GetInt32());
        Assert.False(page.GetProperty("hasNextPage").GetBoolean());
        Assert.False(page.GetProperty("hasPreviousPage").GetBoolean());
        var notification = Assert.Single(page.GetProperty("items").EnumerateArray());
        Assert.Equal("TASK_ASSIGNED", notification.GetProperty("type").GetString());
        Assert.Equal(project.MemberId.ToString(), notification.GetProperty("actor").GetProperty("id").GetString());
        Assert.Equal(ownerEmail, notification.GetProperty("actor").GetProperty("email").GetString());
        var task = notification.GetProperty("task");
        Assert.Equal(taskId, task.GetProperty("id").GetString());
        Assert.Equal(readableId, task.GetProperty("readableId").GetString());
        Assert.Equal("Login page", task.GetProperty("title").GetString());
        Assert.Equal(project.ProjectId.ToString(), task.GetProperty("projectId").GetString());
        Assert.Equal(project.BoardId.ToString(), task.GetProperty("boardId").GetString());
        Assert.False(ownerInbox.TryGetProperty("errors", out var ownerErrors), ownerErrors.ToString());
        var ownerPage = ownerInbox.GetProperty("data").GetProperty("notifications");
        Assert.Equal(0, ownerPage.GetProperty("totalCount").GetInt32());
        Assert.Empty(ownerPage.GetProperty("items").EnumerateArray());

        var removed = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{writerId}}" }) { userId } }
            """);
        Assert.False(removed.TryGetProperty("errors", out var removeErrors), removeErrors.ToString());
        var afterLeaving = await SendGraphQLAsync(inbox, TokenFor(writerId));

        Assert.False(afterLeaving.TryGetProperty("errors", out var leftErrors), leftErrors.ToString());
        var kept = Assert.Single(afterLeaving.GetProperty("data").GetProperty("notifications").GetProperty("items").EnumerateArray());
        Assert.Equal(notification.GetProperty("id").GetString(), kept.GetProperty("id").GetString());
        Assert.Equal("TASK_ASSIGNED", kept.GetProperty("type").GetString());
        Assert.Equal(notification.GetProperty("createdAt").GetString(), kept.GetProperty("createdAt").GetString());
        Assert.Equal(JsonValueKind.Null, kept.GetProperty("task").ValueKind);
        Assert.Equal(JsonValueKind.Null, kept.GetProperty("actor").ValueKind);
    }

    [Fact]
    public async Task UpdateTask_dates_notify_the_other_assignees_once_with_the_old_and_new_days()
    {
        TestProject project;
        Guid writerId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
        }
        var (taskId, readableId) = await CreateTaskThroughTheApiAsync(project.BoardId, "Login page");
        foreach (var mutation in new[]
        {
            $$"""mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{writerId}}" }) { id } }""",
            $$"""mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{project.MemberId}}" }) { id } }""",
            $$"""mutation { updateTask(input: { taskId: "{{taskId}}", dueDate: "2026-12-05T00:00:00Z" }) { id } }""",
            $$"""mutation { updateTask(input: { taskId: "{{taskId}}", dueDate: "2026-12-05T18:00:00-05:00" }) { id } }""",
            $$"""mutation { updateTask(input: { taskId: "{{taskId}}", title: "Login and signup page", priority: HIGH }) { id } }""",
            $$"""mutation { updateTask(input: { taskId: "{{taskId}}", startDate: "2026-12-01T00:00:00Z", dueDate: null }) { id } }"""
        })
        {
            var json = await PostGraphQLAsMemberAsync(project, mutation);
            Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        }
        const string inbox = "query { notifications { totalCount items { type actor { id } task { id readableId title projectName } dateChanges { field oldDate newDate } } } }";

        var writerInbox = await SendGraphQLAsync(inbox, TokenFor(writerId));
        var ownerInbox = await SendGraphQLAsync(inbox, TokenFor(project.MemberId));

        Assert.False(writerInbox.TryGetProperty("errors", out var readErrors), readErrors.ToString());
        var items = writerInbox.GetProperty("data").GetProperty("notifications").GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(new[] { "TASK_DATES_CHANGED", "TASK_DATES_CHANGED", "TASK_ASSIGNED" }, items.Select(i => i.GetProperty("type").GetString()));
        Assert.All(items, i =>
        {
            Assert.Equal(project.MemberId.ToString(), i.GetProperty("actor").GetProperty("id").GetString());
            Assert.Equal(taskId, i.GetProperty("task").GetProperty("id").GetString());
            Assert.Equal(readableId, i.GetProperty("task").GetProperty("readableId").GetString());
            Assert.Equal("Login and signup page", i.GetProperty("task").GetProperty("title").GetString());
            Assert.Equal("Test project", i.GetProperty("task").GetProperty("projectName").GetString());
        });
        Assert.Equal(
            new[] { ("START_DATE", (DateTimeOffset?)null, (DateTimeOffset?)Day(1)), ("DUE_DATE", Day(5), null) },
            DateChanges(items[0]));
        Assert.Equal(new[] { ("DUE_DATE", (DateTimeOffset?)null, (DateTimeOffset?)Day(5)) }, DateChanges(items[1]));
        Assert.Empty(items[2].GetProperty("dateChanges").EnumerateArray());
        Assert.Equal(0, ownerInbox.GetProperty("data").GetProperty("notifications").GetProperty("totalCount").GetInt32());

        static DateTimeOffset Day(int day) => new(2026, 12, day, 0, 0, 0, TimeSpan.Zero);

        static IEnumerable<(string, DateTimeOffset?, DateTimeOffset?)> DateChanges(JsonElement item) =>
            item.GetProperty("dateChanges").EnumerateArray().Select(c => (
                c.GetProperty("field").GetString()!,
                c.GetProperty("oldDate").ValueKind == JsonValueKind.Null ? (DateTimeOffset?)null : DateTimeOffset.Parse(c.GetProperty("oldDate").GetString()!),
                c.GetProperty("newDate").ValueKind == JsonValueKind.Null ? (DateTimeOffset?)null : DateTimeOffset.Parse(c.GetProperty("newDate").GetString()!)));
    }

    [Fact]
    public async Task Notifications_with_a_page_size_over_100_comes_back_with_BAD_USER_INPUT()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, "query { notifications(pageSize: 101) { totalCount } }");

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("BAD_USER_INPUT", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal("Page size must be between 1 and 100.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task SetWorkloadThreshold_without_a_threshold_is_refused_by_the_schema()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { setWorkloadThreshold(input: { projectId: "{{project.ProjectId}}" }) { workloadThreshold } }
            """);

        Assert.True(json.TryGetProperty("errors", out _));
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedWorkloadThresholdAsync(project));
    }

    [Theory]
    [InlineData("", "Login API|Login page|Login tests|Signup API")]
    [InlineData("search: \"LOGIN\"", "Login API|Login page|Login tests")]
    [InlineData("where: { status: { eq: IN_PROGRESS } }", "Login API|Signup API")]
    [InlineData("where: { priority: { in: [HIGH, CRITICAL] } }", "Login API|Login tests|Signup API")]
    [InlineData("where: { assignees: { some: { userId: { eq: \"{writer}\" } } } }", "Login API|Login page")]
    [InlineData("where: { assignees: { some: { userId: { in: [\"{writer}\", \"{reader}\"] } } } }", "Login API|Login page|Signup API")]
    [InlineData("where: { assignees: { any: false } }", "Login tests")]
    [InlineData("search: \"login\", where: { status: { eq: IN_PROGRESS }, assignees: { some: { userId: { eq: \"{writer}\" } } } }", "Login API")]
    [InlineData("search: \"nothing like this\"", "")]
    public async Task Tasks_of_a_board_can_be_searched_and_filtered(string arguments, string expected)
    {
        var (project, writerId, readerId) = await GivenBoardToFilterAsync();
        arguments = arguments.Replace("{writer}", writerId.ToString()).Replace("{reader}", readerId.ToString());

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}", {{arguments}}) { title } }
            """);

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.Equal(
            expected.Split('|', StringSplitOptions.RemoveEmptyEntries),
            json.GetProperty("data").GetProperty("tasks").EnumerateArray().Select(t => t.GetProperty("title").GetString()));
    }

    [Fact]
    public async Task Board_and_its_tasks_take_the_filter_as_a_variable_within_the_cost_limit()
    {
        var (project, writerId, _) = await GivenBoardToFilterAsync();

        var json = await SendGraphQLAsync(
            WebBoardQuery,
            TokenFor(project.MemberId),
            new
            {
                boardId = project.BoardId,
                search = "login",
                where = new { assignees = new { some = new { userId = new { eq = writerId } } } }
            });

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        var data = json.GetProperty("data");
        Assert.Equal(project.BoardId.ToString(), data.GetProperty("board").GetProperty("id").GetString());
        Assert.Equal(new[] { "Login API", "Login page" },
            data.GetProperty("tasks").EnumerateArray().Select(t => t.GetProperty("title").GetString()));
    }

    [Fact]
    public async Task Board_and_its_tasks_load_when_the_filter_variable_is_not_sent()
    {
        var (project, _, _) = await GivenBoardToFilterAsync();

        var json = await SendGraphQLAsync(WebBoardQuery, TokenFor(project.MemberId), new { boardId = project.BoardId });

        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        Assert.Equal(new[] { "Login API", "Login page", "Login tests", "Signup API" },
            json.GetProperty("data").GetProperty("tasks").EnumerateArray().Select(t => t.GetProperty("title").GetString()));
    }

    [Theory]
    [InlineData(WebBoardQuery)]
    [InlineData(WebBacklogQuery)]
    [InlineData(MobileBacklogQuery)]
    public async Task Queries_with_a_filter_variable_use_less_than_half_of_the_cost_limit(string query)
    {
        var cost = await FieldCostAsync(query, new { boardId = Guid.NewGuid(), projectId = Guid.NewGuid(), page = 1, pageSize = 20 });

        Assert.InRange(cost, 1, CostLimit / 2);
    }

    [Fact]
    public async Task Queries_over_the_cost_limit_are_still_refused()
    {
        var query = $"query {{ {string.Concat(Enumerable.Range(0, 101).Select(i => $"b{i}: board(id: \"{Guid.NewGuid()}\") {{ id }} "))} }}";

        Assert.Equal("HC0047", ErrorCode(await PostGraphQLAsync(query)));
    }

    [Fact]
    public async Task Backlog_can_be_filtered_by_assignee_too()
    {
        var (project, _, readerId) = await GivenBoardToFilterAsync();

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { backlog(projectId: "{{project.ProjectId}}", where: { assignees: { some: { userId: { eq: "{{readerId}}" } } } }) { items { title } } }
            """);

        Assert.Equal(new[] { "Login page", "Signup API" }, BacklogTitles(json));
    }

    [Fact]
    public async Task Filtering_a_board_of_a_project_the_user_is_not_in_comes_back_with_NOT_FOUND()
    {
        var (project, _, _) = await GivenBoardToFilterAsync();

        var json = await PostGraphQLAsync($$"""
            query { tasks(boardId: "{{project.BoardId}}", search: "login", where: { assignees: { any: true } }) { title } }
            """);

        var error = Assert.Single(json.GetProperty("errors").EnumerateArray());
        Assert.Equal("NOT_FOUND", error.GetProperty("extensions").GetProperty("code").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("data").ValueKind);
    }

    [Fact]
    public async Task Logout_ends_the_session_so_its_token_no_longer_works()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        await RegisterAsync(email);
        var token = await LoginAsync(email);
        var before = await SendGraphQLAsync("query { me { email } }", token);
        Assert.Equal(email, before.GetProperty("data").GetProperty("me").GetProperty("email").GetString());

        var logout = await SendGraphQLAsync("mutation { logout }", token);

        Assert.True(logout.GetProperty("data").GetProperty("logout").GetBoolean());
        var after = await SendGraphQLAsync("query { me { email } }", token);
        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(after));
    }

    [Fact]
    public async Task Logout_does_not_end_other_users_sessions()
    {
        var mine = $"{Guid.NewGuid():N}@test.local";
        var theirs = $"{Guid.NewGuid():N}@test.local";
        await RegisterAsync(mine);
        await RegisterAsync(theirs);
        var myToken = await LoginAsync(mine);
        var theirToken = await LoginAsync(theirs);

        await SendGraphQLAsync("mutation { logout }", myToken);

        var json = await SendGraphQLAsync("query { me { email } }", theirToken);
        Assert.Equal(theirs, json.GetProperty("data").GetProperty("me").GetProperty("email").GetString());
    }

    [Fact]
    public async Task Logout_ends_only_the_current_session_of_the_same_user()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        await RegisterAsync(email);
        var laptop = await LoginAsync(email);
        var phone = await LoginAsync(email);

        await SendGraphQLAsync("mutation { logout }", laptop);

        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(await SendGraphQLAsync("query { me { email } }", laptop)));
        var stillIn = await SendGraphQLAsync("query { me { email } }", phone);
        Assert.Equal(email, stillIn.GetProperty("data").GetProperty("me").GetProperty("email").GetString());
    }

    [Fact]
    public async Task Logging_out_again_with_an_ended_session_is_refused_safely()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        await RegisterAsync(email);
        var token = await LoginAsync(email);
        await SendGraphQLAsync("mutation { logout }", token);

        var json = await SendGraphQLAsync("mutation { logout }", token);

        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(json));
    }

    [Fact]
    public async Task Logout_without_a_token_is_refused()
    {
        var json = await PostAnonymousGraphQLAsync("mutation { logout }");

        Assert.Equal("AUTH_NOT_AUTHENTICATED", ErrorCode(json));
    }

    [Fact]
    public async Task Cors_allows_any_origin()
    {
        var policy = await _factory.Services.GetRequiredService<ICorsPolicyProvider>()
            .GetPolicyAsync(new DefaultHttpContext(), policyName: null);

        Assert.NotNull(policy);
        Assert.True(policy.AllowAnyOrigin);
    }

    [Fact]
    public async Task Cors_is_off_outside_development()
    {
        var response = await SendPreflightAsync(FrontendOrigin);

        Assert.False(response.Headers.Contains("Access-Control-Allow-Origin"));
    }

    private async Task<List<JsonElement>> GetBoardColumnsAsync(Guid boardId)
    {
        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            query { board(id: "{{boardId}}") { id name columns { id name category position } } }
            """);

        var board = json.GetProperty("data").GetProperty("board");
        Assert.Equal(boardId.ToString(), board.GetProperty("id").GetString());
        return board.GetProperty("columns").EnumerateArray().ToList();
    }

    private Task<JsonElement> PostGraphQLAsync(string query) => SendGraphQLAsync(query, Token);

    private Task<JsonElement> PostAnonymousGraphQLAsync(string query) => SendGraphQLAsync(query, token: null);

    private Task<JsonElement> PostGraphQLAsMemberAsync(TestProject project, string query) =>
        SendGraphQLAsync(query, TokenFor(project.MemberId));

    private async Task<JsonElement> PostGraphQLAsOwnerOfBoardAsync(Guid boardId, string query)
    {
        Guid ownerId;
        await using (var db = database.CreateDbContext())
            ownerId = await TestData.OwnerOfBoardAsync(db, boardId);
        return await SendGraphQLAsync(query, TokenFor(ownerId));
    }

    private Task<JsonElement> AddTaskDependencyAsync(TestProject project, string blockingTaskId, string blockedTaskId) =>
        PostGraphQLAsMemberAsync(project, AddTaskDependencyMutation(blockingTaskId, blockedTaskId));

    private static string AddTaskDependencyMutation(string blockingTaskId, string blockedTaskId) => $$"""
        mutation {
          addTaskDependency(input: { blockingTaskId: "{{blockingTaskId}}", blockedTaskId: "{{blockedTaskId}}" }) {
            blockingTask { readableId blocks { readableId } }
            blockedTask { readableId blockedBy { readableId } }
          }
        }
        """;

    private async Task<Dictionary<string, JsonElement>> TasksWithDependenciesAsync(TestProject project)
    {
        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { readableId blocks { readableId } blockedBy { readableId } } }
            """);
        return json.GetProperty("data").GetProperty("tasks").EnumerateArray()
            .ToDictionary(t => t.GetProperty("readableId").GetString()!);
    }

    private static string[] ReadableIds(JsonElement tasks) =>
        tasks.EnumerateArray().Select(t => t.GetProperty("readableId").GetString()!).ToArray();

    private static (string? StartDate, string? DueDate) Dates(JsonElement task) =>
        (task.GetProperty("startDate").GetString(), task.GetProperty("dueDate").GetString());

    private async Task<JsonElement> ForecastOfAsync(TestProject project, string today = "2026-12-05T00:00:00Z")
    {
        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query {
              projectSummary(projectId: "{{project.ProjectId}}") {
                forecast(today: "{{today}}") {
                  status plannedFinishDate remainingTaskCount incompleteReason warnings
                  finishTask { readableId }
                  missingDueDateCount missingDueDateTasks { readableId }
                  overdueCount overdueTasks { readableId }
                  dependencyConflicts { blockingTask { readableId } blockedTask { readableId startDate dueDate } overlapDays }
                }
              }
            }
            """);
        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        return json.GetProperty("data").GetProperty("projectSummary").GetProperty("forecast");
    }

    private static string[] Codes(JsonElement codes) =>
        codes.EnumerateArray().Select(c => c.GetString()!).ToArray();

    private async Task<JsonElement> ScheduleOfAsync(TestProject project)
    {
        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { schedule(projectId: "{{project.ProjectId}}") { projectId tasks { id readableId startDate dueDate } dependencies { blockingTaskId blockedTaskId } } }
            """);
        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        return json.GetProperty("data").GetProperty("schedule");
    }

    private async Task<(TestProject Project, string TaskId, string SubtaskId, Guid SprintId)> GivenProjectWithTasksAndSprintAsync()
    {
        TestProject project;
        Guid sprintId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            sprintId = await TestData.CreateSprintAsync(db, project.ProjectId);
        }
        var (taskId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "First");
        var (subtaskId, _) = await CreateTaskThroughTheApiAsync(project.BoardId, "Second", taskId);
        return (project, taskId, subtaskId, sprintId);
    }

    private static string AccessQuery(string operation, TestProject project, string taskId, string otherTaskId, Guid sprintId) => operation switch
    {
        "tasks" => $$"""query { tasks(boardId: "{{project.BoardId}}") { id title } }""",
        "board" => $$"""query { board(id: "{{project.BoardId}}") { id name columns { id } } }""",
        "backlog" => $$"""query { backlog(projectId: "{{project.ProjectId}}") { totalCount items { title } } }""",
        "createTask" => $$"""mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Added" }) { id } }""",
        "moveTask" => $$"""mutation { moveTask(input: { taskId: "{{taskId}}", columnId: "{{project.InProgressColumnId}}" }) { id } }""",
        "updateTask" => $$"""mutation { updateTask(input: { taskId: "{{taskId}}", title: "Changed" }) { id } }""",
        "addTaskDependency" => $$"""mutation { addTaskDependency(input: { blockingTaskId: "{{taskId}}", blockedTaskId: "{{otherTaskId}}" }) { blockedTask { id } } }""",
        "assignTask" => $$"""mutation { assignTask(input: { taskId: "{{taskId}}", userId: "{{project.MemberId}}" }) { id assignees { id } } }""",
        "unassignTask" => $$"""mutation { unassignTask(input: { taskId: "{{taskId}}", userId: "{{project.MemberId}}" }) { id assignees { id } } }""",
        "rankTask" => $$"""mutation { rankTask(input: { taskId: "{{taskId}}", afterTaskId: "{{otherTaskId}}" }) { id } }""",
        "workload" => $$"""query { workload(projectId: "{{project.ProjectId}}") { averageOpenTasks members { openTaskCount } } }""",
        "createBoard" => $$"""mutation { createBoard(input: { projectId: "{{project.ProjectId}}", name: "Sprint 2" }) { id } }""",
        "addProjectMember" => $$"""mutation { addProjectMember(input: { projectId: "{{project.ProjectId}}", email: "new.member@test.local" }) { userId } }""",
        "removeProjectMember" => $$"""mutation { removeProjectMember(input: { projectId: "{{project.ProjectId}}", userId: "{{project.MemberId}}" }) { userId } }""",
        "schedule" => $$"""query { schedule(projectId: "{{project.ProjectId}}") { tasks { id title startDate dueDate } dependencies { blockingTaskId blockedTaskId } } }""",
        "deleteSubtask" => $$"""mutation { deleteSubtask(input: { taskId: "{{otherTaskId}}" }) { deletedTaskId parentTask { id } } }""",
        "createSprint" => $$"""mutation { createSprint(input: { boardId: "{{project.BoardId}}", name: "Sprint 3", durationDays: 14 }) { id } }""",
        "startSprint" => $$"""mutation { startSprint(input: { sprintId: "{{sprintId}}" }) { id status } }""",
        "closeSprint" => $$"""mutation { closeSprint(input: { sprintId: "{{sprintId}}" }) { id status } }""",
        "deleteSprint" => $$"""mutation { deleteSprint(input: { sprintId: "{{sprintId}}" }) { deletedSprintId tasksMovedToBacklog { id } } }""",
        "addTasksToSprint" => $$"""mutation { addTasksToSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{taskId}}"] }) { id totalStoryPoints } }""",
        "removeTasksFromSprint" => $$"""mutation { removeTasksFromSprint(input: { sprintId: "{{sprintId}}", taskIds: ["{{taskId}}"] }) { id totalStoryPoints } }""",
        "taskComments" => $$"""query { taskComments(taskId: "{{taskId}}") { totalCount items { body createdAt author { email } } } }""",
        "addTaskComment" => $$"""mutation { addTaskComment(input: { taskId: "{{taskId}}", body: "Looks good" }) { id body } }""",
        "projectSummary" => $$"""query { projectSummary(projectId: "{{project.ProjectId}}") { totalCount subtaskCount statuses { status count subtaskCount percent } forecast(today: "2026-12-05T00:00:00Z") { status plannedFinishDate remainingTaskCount incompleteReason warnings missingDueDateCount missingDueDateTasks { readableId } overdueCount dependencyConflicts { blockingTask { readableId } blockedTask { readableId } overlapDays } } } }""",
        "setWorkloadThreshold" => $$"""mutation { setWorkloadThreshold(input: { projectId: "{{project.ProjectId}}", threshold: 3 }) { workloadThreshold members { isOverloaded } } }""",
        "taskHistory" => $$"""query { taskHistory(taskId: "{{taskId}}") { totalCount items { createdAt actor { email } changes { field oldValue newValue assignee { email } } } } }""",
        "archiveProject" => $$"""mutation { archiveProject(input: { projectId: "{{project.ProjectId}}" }) { id isArchived archivedAt } }""",
        "restoreProject" => $$"""mutation { restoreProject(input: { projectId: "{{project.ProjectId}}" }) { id isArchived archivedAt } }""",
        _ => throw new ArgumentOutOfRangeException(nameof(operation), operation, null)
    };

    private static string NotFoundMessage(string operation, TestProject project, string taskId, string otherTaskId, Guid sprintId) => operation switch
    {
        "tasks" or "board" or "createTask" or "createSprint" => $"Board '{project.BoardId}' was not found.",
        "backlog" or "workload" or "createBoard" or "addProjectMember" or "removeProjectMember" or "schedule" or "projectSummary" or "setWorkloadThreshold"
            or "archiveProject" or "restoreProject" => $"Project '{project.ProjectId}' was not found.",
        "deleteSubtask" => $"Task '{otherTaskId}' was not found.",
        "startSprint" or "closeSprint" or "deleteSprint" or "addTasksToSprint" or "removeTasksFromSprint" => $"Sprint '{sprintId}' was not found.",
        _ => $"Task '{taskId}' was not found."
    };

    private async Task AssertMembersBoardsAndSprintsUnchangedAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var members = await db.projectMembers
            .Where(m => m.ProjectId == project.ProjectId)
            .Select(m => m.UserId)
            .ToListAsync();
        Assert.Equal(project.MemberId, Assert.Single(members));
        var boards = await db.boards
            .Where(b => b.ProjectId == project.ProjectId)
            .Select(b => b.Id)
            .ToListAsync();
        Assert.Equal(project.BoardId, Assert.Single(boards));
        await AssertSprintsUnchangedAsync(project);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedWorkloadThresholdAsync(project));
    }

    private async Task<DateTime?> SavedArchivedAtAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.projects
            .IgnoreQueryFilters()
            .Where(p => p.Id == project.ProjectId)
            .Select(p => p.ArchivedAt)
            .SingleAsync();
    }

    private async Task<int> SavedWorkloadThresholdAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.projects
            .IgnoreQueryFilters()
            .Where(p => p.Id == project.ProjectId)
            .Select(p => p.WorkloadThreshold)
            .SingleAsync();
    }

    private async Task<(DateTime? StartDate, DateTime? EndDate, DateTime? ClosedAt)?> SavedSprintStateAsync(Guid sprintId)
    {
        await using var db = database.CreateDbContext();
        var sprint = await db.sprints.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(s => s.Id == sprintId);
        return sprint is null ? null : (sprint.StartDate, sprint.EndDate, sprint.ClosedAt);
    }

    private async Task AssertSprintsUnchangedAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var sprints = await db.sprints
            .IgnoreQueryFilters()
            .Where(s => s.ProjectId == project.ProjectId)
            .Select(s => new { s.Name, s.StartDate, s.ClosedAt })
            .ToListAsync();
        Assert.All(sprints, s =>
        {
            Assert.Equal("Sprint 1", s.Name);
            Assert.Null(s.StartDate);
            Assert.Null(s.ClosedAt);
        });
    }

    private async Task AssertTasksUnchangedAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var tasks = await db.Set<TaskItem>()
            .Where(t => t.ProjectId == project.ProjectId)
            .OrderBy(t => t.Number)
            .Select(t => new { t.Title, t.ColumnId, t.Rank, t.SprintId })
            .ToListAsync();
        Assert.Equal(new[] { "First", "Second" }, tasks.Select(t => t.Title));
        Assert.All(tasks, t => Assert.Null(t.SprintId));
        Assert.True(string.CompareOrdinal(tasks[0].Rank, tasks[1].Rank) < 0, "The backlog order changed.");
        Assert.All(tasks, t => Assert.Equal(project.BacklogColumnId, t.ColumnId));
        Assert.False(await db.taskDependencies.AnyAsync(d => d.BlockingTask.ProjectId == project.ProjectId));
        Assert.False(await db.assignees.AnyAsync(a => a.Task.ProjectId == project.ProjectId));
        Assert.False(await db.taskComments.IgnoreQueryFilters().AnyAsync(c => c.Task.ProjectId == project.ProjectId));
        Assert.False(await db.notificationEvents.AnyAsync(e => e.ProjectId == project.ProjectId));
        Assert.False(await db.taskHistory.IgnoreQueryFilters().AnyAsync(e => e.Task.ProjectId == project.ProjectId));
    }

    private async Task<string[]> AssigneeIdsInTasksQueryAsync(TestProject project, string taskId)
    {
        var json = await PostGraphQLAsMemberAsync(project, $$"""
            query { tasks(boardId: "{{project.BoardId}}") { id assignees { id } } }
            """);
        var task = json.GetProperty("data").GetProperty("tasks").EnumerateArray()
            .Single(t => t.GetProperty("id").GetString() == taskId);
        return task.GetProperty("assignees").EnumerateArray().Select(a => a.GetProperty("id").GetString()!).ToArray();
    }

    private async Task<(TestProject Project, Guid WriterId, Guid ReaderId)> GivenBoardToFilterAsync()
    {
        TestProject project;
        Guid writerId, readerId, otherBoardId, otherColumnId;
        await using (var db = database.CreateDbContext())
        {
            project = await TestData.CreateProjectAsync(db);
            writerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Writer);
            readerId = await TestData.AddMemberAsync(db, project.ProjectId, ProjectRole.Reader);
            (otherBoardId, otherColumnId) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        }

        await CreateTaskInColumnAsync(project.BoardId, project.InProgressColumnId, "Login API", "HIGH");
        await CreateTaskInColumnAsync(project.BoardId, project.BacklogColumnId, "Login page", "LOW");
        await CreateTaskInColumnAsync(project.BoardId, project.DoneColumnId, "Login tests", "CRITICAL");
        await CreateTaskInColumnAsync(project.BoardId, project.InProgressColumnId, "Signup API", "HIGH");
        await CreateTaskInColumnAsync(otherBoardId, otherColumnId, "Login on another board", "HIGH");

        var tasks = (await PostGraphQLAsMemberAsync(project, $$"""
                query { tasks(boardId: "{{project.BoardId}}") { id title } }
                """))
            .GetProperty("data").GetProperty("tasks").EnumerateArray()
            .ToDictionary(t => t.GetProperty("title").GetString()!, t => t.GetProperty("id").GetString()!);

        foreach (var (title, userId) in new[] { ("Login API", writerId), ("Login page", writerId), ("Login page", readerId), ("Signup API", readerId) })
        {
            var assigned = await PostGraphQLAsMemberAsync(project, $$"""
                mutation { assignTask(input: { taskId: "{{tasks[title]}}", userId: "{{userId}}" }) { id } }
                """);
            Assert.False(assigned.TryGetProperty("errors", out var errors), errors.ToString());
        }

        return (project, writerId, readerId);
    }

    private static string BacklogOf(TestProject project) =>
        $$"""query { backlog(projectId: "{{project.ProjectId}}") { totalCount } }""";

    private string TokenFor(Guid userId) =>
        _factory.Services.GetRequiredService<IAccessTokenService>().Create(userId, $"{userId:N}@test.local").Token;

    private async Task<JsonElement> SendGraphQLAsync(string query, string? token, object? variables = null)
    {
        using var client = _factory.CreateClient();
        if (token is not null)
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var response = await client.PostAsJsonAsync("/graphql", new { query, variables });
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private async Task<double> FieldCostAsync(string query, object variables)
    {
        using var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", Token);
        client.DefaultRequestHeaders.Add("GraphQL-Cost", "validate");

        var response = await client.PostAsJsonAsync("/graphql", new { query, variables });
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        return json.GetProperty("extensions").GetProperty("operationCost").GetProperty("fieldCost").GetDouble();
    }

    private async Task<TestProject> GivenBacklogAsync()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        await CreateTaskInColumnAsync(project.BoardId, project.InProgressColumnId, "Login API", "HIGH");
        await CreateTaskInColumnAsync(project.BoardId, project.BacklogColumnId, "Login page", "LOW");
        await CreateTaskInColumnAsync(project.BoardId, project.DoneColumnId, "Login tests", "CRITICAL");
        await CreateTaskInColumnAsync(project.BoardId, project.InProgressColumnId, "Signup API", "HIGH");
        return project;
    }

    private async Task CreateTaskInColumnAsync(Guid boardId, Guid columnId, string title, string priority)
    {
        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { createTask(input: { boardId: "{{boardId}}", columnId: "{{columnId}}", title: "{{title}}", priority: {{priority}} }) { id } }
            """);
        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
    }

    private static string[] BacklogTitles(JsonElement json)
    {
        Assert.False(json.TryGetProperty("errors", out var errors), errors.ToString());
        return json.GetProperty("data").GetProperty("backlog").GetProperty("items").EnumerateArray()
            .Select(t => t.GetProperty("title").GetString()!)
            .ToArray();
    }

    private async Task<string> RegisterAsync(string email)
    {
        var json = await PostAnonymousGraphQLAsync($$"""
            mutation { register(input: { email: "{{email}}", password: "{{ValidPassword}}" }) { id } }
            """);
        return json.GetProperty("data").GetProperty("register").GetProperty("id").GetString()!;
    }

    private async Task<(Guid BoardId, string TaskId)> GivenTaskThroughTheApiAsync()
    {
        TestProject project;
        await using (var db = database.CreateDbContext())
            project = await TestData.CreateProjectAsync(db);

        var json = await PostGraphQLAsMemberAsync(project, $$"""
            mutation { createTask(input: { boardId: "{{project.BoardId}}", title: "Original title", description: "Original description", priority: LOW }) { id } }
            """);
        return (project.BoardId, json.GetProperty("data").GetProperty("createTask").GetProperty("id").GetString()!);
    }

    private async Task<(string Id, string ReadableId)> CreateTaskThroughTheApiAsync(Guid boardId, string title, string? parentId = null)
    {
        var parent = parentId is null ? "" : $", parentTaskId: \"{parentId}\"";
        var json = await PostGraphQLAsOwnerOfBoardAsync(boardId, $$"""
            mutation { createTask(input: { boardId: "{{boardId}}", title: "{{title}}"{{parent}} }) { id readableId } }
            """);
        var created = json.GetProperty("data").GetProperty("createTask");
        return (created.GetProperty("id").GetString()!, created.GetProperty("readableId").GetString()!);
    }

    private async Task<string> LoginAsync(string email)
    {
        var json = await PostAnonymousGraphQLAsync($$"""
            mutation { login(input: { email: "{{email}}", password: "{{ValidPassword}}" }) { accessToken } }
            """);
        return json.GetProperty("data").GetProperty("login").GetProperty("accessToken").GetString()!;
    }

    private string CreateToken(string signingKey, DateTime notBefore, DateTime expires)
    {
        var jwt = _factory.Services.GetRequiredService<IOptions<JwtOptions>>().Value;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = jwt.Issuer,
            Audience = jwt.Audience,
            IssuedAt = notBefore,
            NotBefore = notBefore,
            Expires = expires,
            Claims = new Dictionary<string, object> { [JwtRegisteredClaimNames.Sub] = Guid.CreateVersion7().ToString() },
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)), SecurityAlgorithms.HmacSha256)
        });
    }

    private static string ErrorCode(JsonElement json) =>
        Assert.Single(json.GetProperty("errors").EnumerateArray())
            .GetProperty("extensions").GetProperty("code").GetString()!;

    private async Task<HttpResponseMessage> SendPreflightAsync(string origin)
    {
        using var client = _factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Options, "/graphql");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type");
        return await client.SendAsync(request);
    }
}
