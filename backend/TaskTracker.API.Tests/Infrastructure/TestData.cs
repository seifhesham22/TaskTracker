using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Tests.Infrastructure;

public record TestProject(
    Guid ProjectId,
    string Key,
    Guid BoardId,
    Guid BacklogColumnId,
    Guid InProgressColumnId,
    Guid DoneColumnId,
    Guid MemberId);

public static class TestData
{
    public static async Task<TestProject> CreateProjectAsync(ApplicationDbContext db)
    {
        var member = NewUser();
        var project = new Project("Test project", NewProjectKey());
        project.ProjectMembers.Add(new ProjectMember
        {
            UserId = member.Id,
            ProjectRole = ProjectRole.Owner,
            JoinedAt = DateTime.UtcNow
        });

        var backlog = NewColumn("Backlog", ColumnCategory.Backlog, "V");
        var inProgress = NewColumn("In requirement state", ColumnCategory.InProgress, "l");
        var done = NewColumn("Done", ColumnCategory.Done, "t");

        var board = new Board { Name = "Board", Position = "V" };
        board.Columns.Add(backlog);
        board.Columns.Add(inProgress);
        board.Columns.Add(done);
        project.Boards.Add(board);

        db.Users.Add(member);
        db.Add(project);
        await db.SaveChangesAsync();

        return new TestProject(project.Id, project.Key, board.Id, backlog.Id, inProgress.Id, done.Id, member.Id);
    }

    public static async Task ArchiveProjectAsync(ApplicationDbContext db, Guid projectId)
    {
        var project = await db.projects.SingleAsync(p => p.Id == projectId);
        project.Archive();
        await db.SaveChangesAsync();
    }

    public static async Task<Guid> CreateUserAsync(ApplicationDbContext db)
    {
        var user = NewUser();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user.Id;
    }

    public static async Task<Guid> AddMemberAsync(
        ApplicationDbContext db, Guid projectId, ProjectRole role, Guid? existingUserId = null)
    {
        var userId = existingUserId ?? AddNewUser(db);
        db.projectMembers.Add(new ProjectMember
        {
            ProjectId = projectId,
            UserId = userId,
            ProjectRole = role,
            JoinedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();
        return userId;
    }

    private static Guid AddNewUser(ApplicationDbContext db)
    {
        var user = NewUser();
        db.Users.Add(user);
        return user.Id;
    }

    public static async Task<(Guid BoardId, Guid ColumnId)> CreateBoardWithColumnAsync(ApplicationDbContext db, Guid projectId)
    {
        var column = NewColumn("Other column", ColumnCategory.ToDo, "V");
        var board = new Board { ProjectId = projectId, Name = "Other board", Position = "l" };
        board.Columns.Add(column);

        db.Add(board);
        await db.SaveChangesAsync();
        return (board.Id, column.Id);
    }

    public static async Task<Guid> CreateEmptyBoardAsync(ApplicationDbContext db, Guid projectId)
    {
        var board = new Board { ProjectId = projectId, Name = "Empty board", Position = "t" };
        db.Add(board);
        await db.SaveChangesAsync();
        return board.Id;
    }

    public static async Task<Guid> CreateSprintAsync(
        ApplicationDbContext db, Guid projectId, string name = "Sprint 1", Guid? boardId = null, bool started = false)
    {
        var sprint = new Sprint(
            projectId,
            boardId ?? await db.boards
                .Where(b => b.ProjectId == projectId)
                .OrderBy(b => b.Position)
                .ThenBy(b => b.Id)
                .Select(b => b.Id)
                .FirstAsync(),
            name,
            14);
        if (started)
            sprint.Start(null);
        db.sprints.Add(sprint);
        await db.SaveChangesAsync();
        return sprint.Id;
    }

    public static async Task StartSprintAsync(ApplicationDbContext db, Guid sprintId)
    {
        var sprint = await db.sprints.SingleAsync(s => s.Id == sprintId);
        sprint.Start(null);
        await db.SaveChangesAsync();
    }

    public static Task PutInSprintAsync(ApplicationDbContext db, Guid taskId, Guid sprintId) =>
        db.Set<TaskItem>()
            .Where(t => t.Id == taskId)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.SprintId, (Guid?)sprintId));

    private static string NewProjectKey() => "T" + Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();

    public static Task<Guid> OwnerOfBoardAsync(ApplicationDbContext db, Guid boardId) =>
        db.boards
            .Where(b => b.Id == boardId)
            .SelectMany(b => b.Project.ProjectMembers)
            .Where(m => m.ProjectRole == ProjectRole.Owner)
            .Select(m => m.UserId)
            .FirstOrDefaultAsync();

    public static Task<Guid> OwnerOfTaskAsync(ApplicationDbContext db, Guid taskId) =>
        db.Set<TaskItem>()
            .Where(t => t.Id == taskId)
            .SelectMany(t => t.Project.ProjectMembers)
            .Where(m => m.ProjectRole == ProjectRole.Owner)
            .Select(m => m.UserId)
            .FirstOrDefaultAsync();

    public static async Task<(Guid Id, string Email)> CreateAccountAsync(ApplicationDbContext db)
    {
        var user = NewUser();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return (user.Id, user.Email!);
    }

    private static User NewUser()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        return new User(email)
        {
            NormalizedEmail = email.ToUpperInvariant(),
            NormalizedUserName = email.ToUpperInvariant()
        };
    }

    private static BoardColumn NewColumn(string name, ColumnCategory category, string position) =>
        new() { Name = name, Category = category, Color = "#8A90A0", Position = position };
}