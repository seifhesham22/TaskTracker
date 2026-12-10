using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Boards.CreateBoard;
using TaskTracker.API.Features.Projects.ArchiveProject;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Projects;

[Collection(nameof(PostgresCollection))]
public class ArchiveProjectHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task The_owner_archives_the_project_and_gets_it_back_as_archived()
    {
        var project = await GivenProjectAsync();
        var before = DateTime.UtcNow;

        var archived = await ArchiveAsync(project);

        Assert.Equal(project.ProjectId, archived.Id);
        Assert.Equal(ProjectRole.Owner, archived.Role);
        Assert.True(archived.IsArchived);
        Assert.InRange(archived.ArchivedAt!.Value, before.AddSeconds(-1), DateTime.UtcNow.AddSeconds(1));
        Assert.Equal(archived.ArchivedAt, await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task Archiving_keeps_the_boards_columns_members_sprints_and_tasks()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        var sprintId = await GivenSprintAsync(project);
        var taskId = await GivenTaskAsync(project);
        var before = await ContentsAsync(project);

        await ArchiveAsync(project);

        Assert.Equal(before, await ContentsAsync(project));
        await using var db = database.CreateDbContext();
        Assert.True(await db.projectMembers.AnyAsync(m => m.ProjectId == project.ProjectId && m.UserId == writerId));
        Assert.True(await db.sprints.AnyAsync(s => s.Id == sprintId));
        Assert.True(await db.Set<TaskItem>().AnyAsync(t => t.Id == taskId));
    }

    [Fact]
    public async Task Archiving_an_archived_project_again_keeps_the_first_time()
    {
        var project = await GivenProjectAsync();
        var first = await ArchiveAsync(project);

        var again = await ArchiveAsync(project);

        Assert.True(again.IsArchived);
        Assert.Equal(first.ArchivedAt, again.ArchivedAt);
        Assert.Equal(first.ArchivedAt, await SavedArchivedAtAsync(project));
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_archive_the_project(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var memberId = await GivenMemberAsync(project, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => ArchiveAsAsync(project.ProjectId, memberId));

        Assert.Equal("Only the owner of the project can archive it.", error.Message);
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => ArchiveAsAsync(project.ProjectId, other.MemberId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task An_unknown_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var projectId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => ArchiveAsAsync(projectId, project.MemberId));

        Assert.Equal($"Project '{projectId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_project_comes_back_as_not_found_and_stays_as_it_was()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => ArchiveAsync(project));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task A_change_saved_while_the_project_is_being_archived_is_kept_and_the_project_is_still_archived()
    {
        var project = await GivenProjectAsync();
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM projects"),
            () => CreateBoardAsync(project, "Added meanwhile")));

        var archived = await ArchiveAsAsync(db, project.ProjectId, project.MemberId);

        Assert.True(archived.IsArchived);
        Assert.NotNull(await SavedArchivedAtAsync(project));
        await using var saved = database.CreateDbContext();
        Assert.True(await saved.boards.AnyAsync(b => b.ProjectId == project.ProjectId && b.Name == "Added meanwhile"));
    }

    [Fact]
    public async Task A_failure_while_saving_leaves_the_project_active()
    {
        var project = await GivenProjectAsync();
        var trigger = $"fail_archive_{project.ProjectId:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_project_archive() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while archiving the project.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE UPDATE ON projects
            FOR EACH ROW WHEN (NEW."Id" = '{project.ProjectId}')
            EXECUTE FUNCTION fail_project_archive();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON projects;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => ArchiveAsync(project));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        Assert.Null(await SavedArchivedAtAsync(project));
        await CreateBoardAsync(project, "Still active");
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

    private async Task<Guid> GivenSprintAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateSprintAsync(db, project.ProjectId);
    }

    private async Task<Guid> GivenTaskAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var task = new TaskItem(project.ProjectId, project.BoardId, project.BacklogColumnId, "Kept", "V");
        task.ChangeRank("V");
        db.Add(task);
        await db.SaveChangesAsync();
        return task.Id;
    }

    private async Task<string> ContentsAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        var boards = await db.boards.CountAsync(b => b.ProjectId == project.ProjectId);
        var columns = await db.boardColumns.CountAsync(c => c.Board.ProjectId == project.ProjectId);
        var members = await db.projectMembers.CountAsync(m => m.ProjectId == project.ProjectId);
        var sprints = await db.sprints.CountAsync(s => s.ProjectId == project.ProjectId);
        var tasks = await db.Set<TaskItem>().IgnoreQueryFilters().CountAsync(t => t.ProjectId == project.ProjectId);
        return $"{boards}|{columns}|{members}|{sprints}|{tasks}";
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

    private async Task CreateBoardAsync(TestProject project, string name)
    {
        await using var db = database.CreateDbContext();
        await new CreateBoardHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CreateBoardInput(project.ProjectId, name), project.MemberId, CancellationToken.None);
    }

    private Task<ProjectNode> ArchiveAsync(TestProject project) => ArchiveAsAsync(project.ProjectId, project.MemberId);

    private async Task<ProjectNode> ArchiveAsAsync(Guid projectId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await ArchiveAsAsync(db, projectId, userId);
    }

    private Task<ProjectNode> ArchiveAsAsync(ApplicationDbContext db, Guid projectId, Guid userId) =>
        new ArchiveProjectHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new ArchiveProjectInput(projectId), userId, CancellationToken.None);
}
