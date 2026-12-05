using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Boards.CreateBoard;
using TaskTracker.API.Features.Projects.GetProjects;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Projects.RestoreProject;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Projects;

[Collection(nameof(PostgresCollection))]
public class RestoreProjectHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task The_owner_restores_an_archived_project_and_gets_it_back_as_active()
    {
        var project = await GivenArchivedProjectAsync();

        var restored = await RestoreAsync(project);

        Assert.Equal(project.ProjectId, restored.Id);
        Assert.Equal(ProjectRole.Owner, restored.Role);
        Assert.False(restored.IsArchived);
        Assert.Null(restored.ArchivedAt);
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task A_restored_project_can_change_again()
    {
        var project = await GivenArchivedProjectAsync();
        await Assert.ThrowsAsync<ProjectArchivedException>(() => CreateBoardAsync(project, "Sprint 2"));

        await RestoreAsync(project);

        await CreateBoardAsync(project, "Sprint 2");
        await using var db = database.CreateDbContext();
        Assert.True(await db.boards.AnyAsync(b => b.ProjectId == project.ProjectId && b.Name == "Sprint 2"));
    }

    [Fact]
    public async Task A_restored_project_is_back_in_the_active_list_of_every_member_with_their_role()
    {
        var project = await GivenArchivedProjectAsync();
        var readerId = await GivenMemberAsync(project, ProjectRole.Reader);
        Assert.Empty(await ProjectsOfAsync(readerId, archived: false));

        await RestoreAsync(project);

        var listed = Assert.Single(await ProjectsOfAsync(readerId, archived: false));
        Assert.Equal(project.ProjectId, listed.Id);
        Assert.Equal(ProjectRole.Reader, listed.Role);
        Assert.Empty(await ProjectsOfAsync(readerId, archived: true));
    }

    [Fact]
    public async Task Restoring_a_project_that_is_not_archived_returns_it_unchanged()
    {
        var project = await GivenProjectAsync();

        var restored = await RestoreAsync(project);

        Assert.False(restored.IsArchived);
        Assert.Null(await SavedArchivedAtAsync(project));
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_restore_the_project(ProjectRole role)
    {
        var project = await GivenArchivedProjectAsync();
        var memberId = await GivenMemberAsync(project, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => RestoreAsAsync(project.ProjectId, memberId));

        Assert.Equal("Only the owner of the project can restore it.", error.Message);
        Assert.NotNull(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_the_project_stays_archived()
    {
        var project = await GivenArchivedProjectAsync();
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => RestoreAsAsync(project.ProjectId, other.MemberId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.NotNull(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task An_unknown_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var projectId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => RestoreAsAsync(projectId, project.MemberId));

        Assert.Equal($"Project '{projectId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_project_comes_back_as_not_found_and_stays_archived()
    {
        var project = await GivenArchivedProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => RestoreAsync(project));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.NotNull(await SavedArchivedAtAsync(project));
    }

    [Fact]
    public async Task A_failure_while_saving_leaves_the_project_archived()
    {
        var project = await GivenArchivedProjectAsync();
        var trigger = $"fail_restore_{project.ProjectId:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_project_restore() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while restoring the project.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE UPDATE ON projects
            FOR EACH ROW WHEN (NEW."Id" = '{project.ProjectId}')
            EXECUTE FUNCTION fail_project_restore();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON projects;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => RestoreAsync(project));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        Assert.NotNull(await SavedArchivedAtAsync(project));
        await Assert.ThrowsAsync<ProjectArchivedException>(() => CreateBoardAsync(project, "Sprint 2"));
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private async Task<TestProject> GivenArchivedProjectAsync()
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);
        await TestData.ArchiveProjectAsync(db, project.ProjectId);
        return project;
    }

    private async Task<Guid> GivenMemberAsync(TestProject project, ProjectRole role)
    {
        await using var db = database.CreateDbContext();
        return await TestData.AddMemberAsync(db, project.ProjectId, role);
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

    private Task<IReadOnlyList<ProjectNode>> ProjectsOfAsync(Guid userId, bool archived) =>
        new GetProjectsHandler(database).HandleAsync(userId, archived, CancellationToken.None);

    private async Task CreateBoardAsync(TestProject project, string name)
    {
        await using var db = database.CreateDbContext();
        await new CreateBoardHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CreateBoardInput(project.ProjectId, name), project.MemberId, CancellationToken.None);
    }

    private Task<ProjectNode> RestoreAsync(TestProject project) => RestoreAsAsync(project.ProjectId, project.MemberId);

    private async Task<ProjectNode> RestoreAsAsync(Guid projectId, Guid userId)
    {
        await using var db = database.CreateDbContext();
        return await new RestoreProjectHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new RestoreProjectInput(projectId), userId, CancellationToken.None);
    }
}
