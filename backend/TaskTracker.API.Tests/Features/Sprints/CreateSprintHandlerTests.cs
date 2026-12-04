using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Sprints.CreateSprint;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Sprints;

[Collection(nameof(PostgresCollection))]
public class CreateSprintHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task Saves_the_sprint_on_the_board_as_planned_with_its_days_and_no_dates()
    {
        var project = await GivenProjectAsync();

        var created = await CreateAsync(project, "  Sprint 3  ", 14);

        Assert.Equal("Sprint 3", created.Name);
        Assert.Equal(project.ProjectId, created.ProjectId);
        Assert.Equal(project.BoardId, created.BoardId);
        Assert.Equal(14, created.DurationDays);
        Assert.Equal(SprintStatus.Planned, created.Status);
        Assert.Null(created.StartDate);
        Assert.Null(created.EndDate);
        Assert.Null(created.ClosedAt);
        var saved = Assert.Single(await SavedSprintsAsync(project));
        Assert.Equal(created.Id, saved.Id);
        Assert.Equal(project.BoardId, saved.BoardId);
        Assert.Equal("Sprint 3", saved.Name);
        Assert.Equal(14, saved.DurationDays);
        Assert.Null(saved.StartDate);
        Assert.Null(saved.EndDate);
        Assert.Null(saved.ClosedAt);
    }

    [Fact]
    public async Task A_planned_sprint_can_be_created_while_another_one_is_active()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await TestData.CreateSprintAsync(db, project.ProjectId, "Sprint 2", started: true);

        var created = await CreateAsync(project, "Sprint 3", 7);

        Assert.Equal(SprintStatus.Planned, created.Status);
        Assert.Equal(2, (await SavedSprintsAsync(project)).Count);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(31)]
    public async Task Refuses_a_length_outside_1_to_30_days_and_saves_nothing(int days)
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateAsync(project, "Sprint 3", days));

        Assert.Equal("A sprint must last from 1 to 30 days.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task Refuses_an_empty_name_and_saves_nothing()
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateAsync(project, "   ", 14));

        Assert.Equal("Sprint name cannot be empty or only spaces.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Theory]
    [InlineData("Sprint 3")]
    [InlineData("  sprint 3 ")]
    [InlineData("SPRINT 3")]
    public async Task Refuses_a_name_already_used_on_the_board_in_any_case(string name)
    {
        var project = await GivenProjectAsync();
        await CreateAsync(project, "Sprint 3", 14);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => CreateAsync(project, name, 14));

        Assert.Equal($"A sprint named '{name.Trim()}' already exists on this board.", error.Message);
        Assert.Single(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task The_same_name_can_be_used_on_another_board()
    {
        var project = await GivenProjectAsync();
        Guid otherBoardId;
        await using (var db = database.CreateDbContext())
            (otherBoardId, _) = await TestData.CreateBoardWithColumnAsync(db, project.ProjectId);
        await CreateAsync(project, "Sprint 3", 14);

        var other = await CreateAsAsync(otherBoardId, project.MemberId, "Sprint 3", 14);

        Assert.Equal(otherBoardId, other.BoardId);
        Assert.Equal(2, (await SavedSprintsAsync(project)).Count);
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_create_sprints(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        Guid memberId;
        await using (var db = database.CreateDbContext())
            memberId = await TestData.AddMemberAsync(db, project.ProjectId, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() =>
            CreateAsAsync(project.BoardId, memberId, "Sprint 3", 14));

        Assert.Equal("Only the owner of the project can create sprints.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task A_user_who_is_not_a_member_gets_not_found_and_nothing_is_saved()
    {
        var project = await GivenProjectAsync();
        Guid outsiderId;
        await using (var db = database.CreateDbContext())
            outsiderId = await TestData.CreateUserAsync(db);

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateAsAsync(project.BoardId, outsiderId, "Sprint 3", 14));

        Assert.Equal($"Board '{project.BoardId}' was not found.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task An_unknown_board_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateAsAsync(unknownId, project.MemberId, "Sprint 3", 14));

        Assert.Equal($"Board '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_board_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.boards.Where(b => b.Id == project.BoardId)
                .ExecuteUpdateAsync(s => s.SetProperty(b => b.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CreateAsync(project, "Sprint 3", 14));

        Assert.Equal($"Board '{project.BoardId}' was not found.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task A_board_of_a_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CreateAsync(project, "Sprint 3", 14));

        Assert.Equal($"Board '{project.BoardId}' was not found.", error.Message);
    }

    [Fact]
    public async Task Two_requests_with_the_same_name_at_the_same_time_save_one_sprint()
    {
        var project = await GivenProjectAsync();

        var results = await Task.WhenAll(
            TryCreateAsync(project, "Sprint 3"),
            TryCreateAsync(project, "sprint 3"));

        Assert.Single(results, r => r is null);
        Assert.Single(results, r => r is BadUserInputException);
        Assert.Single(await SavedSprintsAsync(project));
    }

    private async Task<TestProject> GivenProjectAsync()
    {
        await using var db = database.CreateDbContext();
        return await TestData.CreateProjectAsync(db);
    }

    private Task<SprintNode> CreateAsync(TestProject project, string name, int days) =>
        CreateAsAsync(project.BoardId, project.MemberId, name, days);

    private async Task<SprintNode> CreateAsAsync(Guid boardId, Guid userId, string name, int days)
    {
        await using var db = database.CreateDbContext();
        return await new CreateSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CreateSprintInput(boardId, name, days), userId, CancellationToken.None);
    }

    private async Task<Exception?> TryCreateAsync(TestProject project, string name)
    {
        try
        {
            await CreateAsync(project, name, 14);
            return null;
        }
        catch (Exception error)
        {
            return error;
        }
    }

    private async Task<List<Sprint>> SavedSprintsAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.sprints.IgnoreQueryFilters().AsNoTracking().Where(s => s.ProjectId == project.ProjectId).ToListAsync();
    }
}
