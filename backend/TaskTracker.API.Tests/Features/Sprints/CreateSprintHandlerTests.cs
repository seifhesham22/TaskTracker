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
    private static readonly DateTimeOffset December7 = new(2026, 12, 7, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset December20 = new(2026, 12, 20, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Saves_the_sprint_and_returns_it_open()
    {
        var project = await GivenProjectAsync();

        var created = await CreateAsync(project, "  Sprint 3  ", December7, December20);

        Assert.Equal("Sprint 3", created.Name);
        Assert.Equal(project.ProjectId, created.ProjectId);
        Assert.Equal(December7.UtcDateTime, created.StartDate);
        Assert.Equal(December20.UtcDateTime, created.EndDate);
        Assert.Equal(SprintStatus.Open, created.Status);
        Assert.Null(created.ClosedAt);
        var saved = Assert.Single(await SavedSprintsAsync(project));
        Assert.Equal(created.Id, saved.Id);
        Assert.Equal("Sprint 3", saved.Name);
        Assert.Equal(December7.UtcDateTime, saved.StartDate);
        Assert.Equal(December20.UtcDateTime, saved.EndDate);
        Assert.Null(saved.ClosedAt);
    }

    [Fact]
    public async Task Saves_the_days_written_in_any_offset_as_midnight_UTC()
    {
        var project = await GivenProjectAsync();

        await CreateAsync(
            project,
            "Sprint 3",
            new DateTimeOffset(2026, 12, 7, 0, 0, 0, TimeSpan.FromHours(7)),
            new DateTimeOffset(2026, 12, 20, 21, 30, 0, TimeSpan.FromHours(-8)));

        var saved = Assert.Single(await SavedSprintsAsync(project));
        Assert.Equal(new DateTime(2026, 12, 7, 0, 0, 0, DateTimeKind.Utc), saved.StartDate);
        Assert.Equal(new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc), saved.EndDate);
    }

    [Fact]
    public async Task Refuses_an_end_date_before_the_start_date_and_saves_nothing()
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateAsync(project, "Sprint 3", December20, December7));

        Assert.Equal("The end date cannot be before the start date.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task Refuses_an_empty_name_and_saves_nothing()
    {
        var project = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => CreateAsync(project, "   ", December7, December20));

        Assert.Equal("Sprint name cannot be empty or only spaces.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Theory]
    [InlineData("Sprint 3")]
    [InlineData("  sprint 3 ")]
    [InlineData("SPRINT 3")]
    public async Task Refuses_a_name_already_used_in_the_project_in_any_case(string name)
    {
        var project = await GivenProjectAsync();
        await CreateAsync(project, "Sprint 3", December7, December20);

        var error = await Assert.ThrowsAsync<BadUserInputException>(() => CreateAsync(project, name, December7, December20));

        Assert.Equal($"A sprint named '{name.Trim()}' already exists in this project.", error.Message);
        Assert.Single(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task The_same_name_can_be_used_in_another_project()
    {
        var first = await GivenProjectAsync();
        var second = await GivenProjectAsync();
        await CreateAsync(first, "Sprint 3", December7, December20);

        await CreateAsync(second, "Sprint 3", December7, December20);

        Assert.Single(await SavedSprintsAsync(second));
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
            CreateAsAsync(project.ProjectId, memberId, "Sprint 3", December7, December20));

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
            CreateAsAsync(project.ProjectId, outsiderId, "Sprint 3", December7, December20));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.Empty(await SavedSprintsAsync(project));
    }

    [Fact]
    public async Task An_unknown_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            CreateAsAsync(unknownId, project.MemberId, "Sprint 3", December7, December20));

        Assert.Equal($"Project '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => CreateAsync(project, "Sprint 3", December7, December20));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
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

    private Task<SprintNode> CreateAsync(TestProject project, string name, DateTimeOffset start, DateTimeOffset end) =>
        CreateAsAsync(project.ProjectId, project.MemberId, name, start, end);

    private async Task<SprintNode> CreateAsAsync(Guid projectId, Guid userId, string name, DateTimeOffset start, DateTimeOffset end)
    {
        await using var db = database.CreateDbContext();
        return await new CreateSprintHandler(db, new ProjectMembershipService(database))
            .HandleAsync(new CreateSprintInput(projectId, name, start, end), userId, CancellationToken.None);
    }

    private async Task<Exception?> TryCreateAsync(TestProject project, string name)
    {
        try
        {
            await CreateAsync(project, name, December7, December20);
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
