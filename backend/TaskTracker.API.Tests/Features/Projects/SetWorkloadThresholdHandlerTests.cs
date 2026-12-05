using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Features.Projects.ArchiveProject;
using TaskTracker.API.Features.Projects.GetWorkload;
using TaskTracker.API.Features.Projects.Nodes;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Projects.SetWorkloadThreshold;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Features.Projects;

[Collection(nameof(PostgresCollection))]
public class SetWorkloadThresholdHandlerTests(PostgresFixture database)
{
    [Fact]
    public async Task The_owner_changes_the_threshold_it_is_saved_and_the_workload_comes_back_with_the_new_warnings()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        await GivenOpenTasksAsync(project, writerId, 3);
        Assert.False(Member(await WorkloadAsync(project), writerId).IsOverloaded);

        var workload = await SetAsync(project, 2);

        Assert.Equal(2, workload.WorkloadThreshold);
        var writer = Member(workload, writerId);
        Assert.Equal(3, writer.OpenTaskCount);
        Assert.True(writer.IsOverloaded);
        Assert.False(Member(workload, project.MemberId).IsOverloaded);
        Assert.Equal(2, await SavedThresholdAsync(project));
        var reloaded = await WorkloadAsync(project);
        Assert.Equal(2, reloaded.WorkloadThreshold);
        Assert.True(Member(reloaded, writerId).IsOverloaded);
    }

    [Fact]
    public async Task Raising_the_threshold_to_the_open_task_count_clears_the_warning_and_lowering_it_brings_it_back()
    {
        var project = await GivenProjectAsync();
        await GivenOpenTasksAsync(project, project.MemberId, 3);

        Assert.True(Member(await SetAsync(project, 2), project.MemberId).IsOverloaded);
        Assert.False(Member(await SetAsync(project, 3), project.MemberId).IsOverloaded);
        Assert.False(Member(await SetAsync(project, 4), project.MemberId).IsOverloaded);
        Assert.True(Member(await SetAsync(project, 2), project.MemberId).IsOverloaded);
        Assert.Equal(2, await SavedThresholdAsync(project));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(100)]
    public async Task The_lowest_and_the_highest_threshold_are_saved(int threshold)
    {
        var project = await GivenProjectAsync();

        var workload = await SetAsync(project, threshold);

        Assert.Equal(threshold, workload.WorkloadThreshold);
        Assert.Equal(threshold, await SavedThresholdAsync(project));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-3)]
    [InlineData(101)]
    public async Task A_threshold_outside_1_to_100_is_refused_and_the_saved_one_stays(int threshold)
    {
        var project = await GivenProjectAsync();
        await SetAsync(project, 7);

        var error = await Assert.ThrowsAsync<DomainException>(() => SetAsync(project, threshold));

        Assert.Equal("Workload threshold must be between 1 and 100 open tasks.", error.Message);
        Assert.Equal(7, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task Sending_the_saved_threshold_again_changes_nothing()
    {
        var project = await GivenProjectAsync();
        await SetAsync(project, 7);
        var updatedAt = await SavedUpdatedAtAsync(project);

        var workload = await SetAsync(project, 7);

        Assert.Equal(7, workload.WorkloadThreshold);
        Assert.Equal(7, await SavedThresholdAsync(project));
        Assert.Equal(updatedAt, await SavedUpdatedAtAsync(project));
    }

    [Fact]
    public async Task The_threshold_belongs_to_one_project_only()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();

        await SetAsync(project, 9);

        Assert.Equal(9, await SavedThresholdAsync(project));
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(other));
        Assert.Equal(Project.DefaultWorkloadThreshold, (await WorkloadAsync(other)).WorkloadThreshold);
    }

    [Theory]
    [InlineData(ProjectRole.Writer)]
    [InlineData(ProjectRole.Reader)]
    public async Task Only_the_owner_can_change_the_threshold(ProjectRole role)
    {
        var project = await GivenProjectAsync();
        var memberId = await GivenMemberAsync(project, role);

        var error = await Assert.ThrowsAsync<ForbiddenException>(() => SetAsync(project, 2, memberId));

        Assert.Equal("Only the owner of the project can change the workload threshold.", error.Message);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task Someone_who_is_not_a_member_gets_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        var other = await GivenProjectAsync();

        var error = await Assert.ThrowsAsync<NotFoundException>(() => SetAsync(project, 2, other.MemberId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task A_removed_member_gets_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        var writerId = await GivenMemberAsync(project, ProjectRole.Writer);
        await using (var db = database.CreateDbContext())
            await new RemoveProjectMemberHandler(db, new ProjectMembershipService(database))
                .HandleAsync(new RemoveProjectMemberInput(project.ProjectId, writerId), project.MemberId, CancellationToken.None);

        var error = await Assert.ThrowsAsync<NotFoundException>(() => SetAsync(project, 2, writerId));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task An_unknown_project_comes_back_as_not_found()
    {
        var project = await GivenProjectAsync();
        var unknownId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            SetAsync(project with { ProjectId = unknownId }, 2, project.MemberId));

        Assert.Equal($"Project '{unknownId}' was not found.", error.Message);
    }

    [Fact]
    public async Task A_deleted_project_comes_back_as_not_found_and_nothing_changes()
    {
        var project = await GivenProjectAsync();
        await using (var db = database.CreateDbContext())
            await db.projects.Where(p => p.Id == project.ProjectId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDeleted, true));

        var error = await Assert.ThrowsAsync<NotFoundException>(() => SetAsync(project, 2));

        Assert.Equal($"Project '{project.ProjectId}' was not found.", error.Message);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task The_threshold_of_an_archived_project_cannot_change()
    {
        var project = await GivenProjectAsync();
        await ArchiveAsync(project);

        var error = await Assert.ThrowsAsync<ProjectArchivedException>(() => SetAsync(project, 2));

        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.Message);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task A_threshold_sent_while_the_project_is_being_archived_is_not_saved()
    {
        var project = await GivenProjectAsync();
        await using var db = database.CreateDbContext(new RunOnceAfterQuery(
            sql => sql.Contains("FROM projects"),
            () => ArchiveAsync(project)));
        var membership = new ProjectMembershipService(database);

        var error = await Assert.ThrowsAsync<ProjectArchivedException>(() =>
            new SetWorkloadThresholdHandler(db, membership, new GetWorkloadHandler(database, membership))
                .HandleAsync(new SetWorkloadThresholdInput(project.ProjectId, 2), project.MemberId, CancellationToken.None));

        Assert.Equal("Project 'Test project' is archived, so it can't change. The owner can restore it to make changes again.", error.Message);
        Assert.Equal(Project.DefaultWorkloadThreshold, await SavedThresholdAsync(project));
    }

    [Fact]
    public async Task A_failure_while_saving_keeps_the_old_threshold()
    {
        var project = await GivenProjectAsync();
        await SetAsync(project, 7);
        var trigger = $"fail_threshold_{project.ProjectId:N}";
        var createTrigger = $"""
            CREATE OR REPLACE FUNCTION fail_workload_threshold() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'The database failed while saving the threshold.';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER {trigger}
            BEFORE UPDATE ON projects
            FOR EACH ROW WHEN (NEW."Id" = '{project.ProjectId}')
            EXECUTE FUNCTION fail_workload_threshold();
            """;
        var dropTrigger = $"DROP TRIGGER {trigger} ON projects;";
        await using (var db = database.CreateDbContext())
            await db.Database.ExecuteSqlRawAsync(createTrigger);

        try
        {
            await Assert.ThrowsAsync<DbUpdateException>(() => SetAsync(project, 2));
        }
        finally
        {
            await using var db = database.CreateDbContext();
            await db.Database.ExecuteSqlRawAsync(dropTrigger);
        }

        Assert.Equal(7, await SavedThresholdAsync(project));
        Assert.Equal(7, (await WorkloadAsync(project)).WorkloadThreshold);
    }

    [Fact]
    public async Task Changes_sent_at_the_same_time_all_succeed_and_one_of_them_is_saved()
    {
        var project = await GivenProjectAsync();

        var results = await Task.WhenAll(SetAsync(project, 3), SetAsync(project, 7), SetAsync(project, 9));

        var saved = await SavedThresholdAsync(project);
        Assert.Contains(saved, new[] { 3, 7, 9 });
        Assert.Equal(saved, (await WorkloadAsync(project)).WorkloadThreshold);
        Assert.All(results, r => Assert.Contains(r.WorkloadThreshold, new[] { 3, 7, 9 }));
    }

    private static MemberWorkloadNode Member(ProjectWorkloadNode workload, Guid userId) =>
        workload.Members.Single(m => m.UserId == userId);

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

    private async Task<Guid> GivenMemberAsync(TestProject project, ProjectRole role)
    {
        await using var db = database.CreateDbContext();
        return await TestData.AddMemberAsync(db, project.ProjectId, role);
    }

    private async Task GivenOpenTasksAsync(TestProject project, Guid assigneeId, int count)
    {
        for (var i = 0; i < count; i++)
        {
            await using var db = database.CreateDbContext();
            await new CreateTaskHandler(db, new TaskPositionService(db), new ProjectMembershipService(database), new TaskNotifier(db)).HandleAsync(
                new CreateTaskInput(project.BoardId, null, $"Task {i}", null, assigneeId, null, null),
                project.MemberId,
                CancellationToken.None);
        }
    }

    private async Task<ProjectWorkloadNode> SetAsync(TestProject project, int threshold, Guid? userId = null)
    {
        await using var db = database.CreateDbContext();
        var membership = new ProjectMembershipService(database);
        return await new SetWorkloadThresholdHandler(db, membership, new GetWorkloadHandler(database, membership))
            .HandleAsync(new SetWorkloadThresholdInput(project.ProjectId, threshold), userId ?? project.MemberId, CancellationToken.None);
    }

    private Task<ProjectWorkloadNode> WorkloadAsync(TestProject project) =>
        new GetWorkloadHandler(database, new ProjectMembershipService(database))
            .HandleAsync(project.ProjectId, project.MemberId, CancellationToken.None);

    private async Task<DateTime?> SavedUpdatedAtAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.projects.IgnoreQueryFilters()
            .Where(p => p.Id == project.ProjectId)
            .Select(p => p.UpdatedAt)
            .SingleAsync();
    }

    private async Task<int> SavedThresholdAsync(TestProject project)
    {
        await using var db = database.CreateDbContext();
        return await db.projects.IgnoreQueryFilters()
            .Where(p => p.Id == project.ProjectId)
            .Select(p => p.WorkloadThreshold)
            .SingleAsync();
    }
}
