using Microsoft.EntityFrameworkCore;
using Npgsql;
using TaskTracker.API.Tests.Infrastructure;

namespace TaskTracker.API.Tests.Data;

[Collection(nameof(PostgresCollection))]
public class WorkloadThresholdDatabaseTests(PostgresFixture database)
{
    [Fact]
    public async Task Database_gives_a_project_saved_without_a_threshold_the_default_of_5()
    {
        await using var db = database.CreateDbContext();
        var projectId = Guid.NewGuid();

        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO projects ("Id", "Name", "Key", "LastTaskNumber", "IsDeleted", "CreatedAt")
            VALUES ({projectId}, 'No threshold', {NewKey()}, 0, false, now())
            """);

        Assert.Equal(5, await db.projects.Where(p => p.Id == projectId).Select(p => p.WorkloadThreshold).SingleAsync());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(101)]
    public async Task Database_refuses_a_threshold_outside_1_to_100(int threshold)
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);

        var error = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlInterpolatedAsync(
                $"""UPDATE projects SET "WorkloadThreshold" = {threshold} WHERE "Id" = {project.ProjectId}"""));

        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_projects_WorkloadThreshold_Range", error.ConstraintName);
        Assert.Equal(5, await db.projects.Where(p => p.Id == project.ProjectId).Select(p => p.WorkloadThreshold).SingleAsync());
    }

    [Theory]
    [InlineData(1)]
    [InlineData(100)]
    public async Task Database_saves_the_lowest_and_the_highest_threshold(int threshold)
    {
        await using var db = database.CreateDbContext();
        var project = await TestData.CreateProjectAsync(db);

        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""UPDATE projects SET "WorkloadThreshold" = {threshold} WHERE "Id" = {project.ProjectId}""");

        Assert.Equal(threshold, await db.projects.Where(p => p.Id == project.ProjectId).Select(p => p.WorkloadThreshold).SingleAsync());
    }

    private static string NewKey() => "W" + Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
}
