using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Testcontainers.PostgreSql;
using TaskTracker.API.Data;

namespace TaskTracker.API.Tests.Data;

public class WorkloadThresholdMigrationTests : IAsyncLifetime
{
    private const string MigrationBeforeThreshold = "20261204175344_AddTaskComments";

    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17").Build();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    [Fact]
    public async Task Gives_every_existing_project_the_default_threshold_of_5()
    {
        await using var db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(_container.GetConnectionString()).Options);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(MigrationBeforeThreshold);

        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO projects ("Id", "Name", "Key", "LastTaskNumber", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000a1', 'Active', 'ACT', 0, false, now()),
                ('00000000-0000-0000-0000-0000000000a2', 'Deleted', 'DEL', 0, true, now());
            """);

        await migrator.MigrateAsync();

        var thresholds = await db.projects.IgnoreQueryFilters().AsNoTracking()
            .OrderBy(p => p.Id)
            .Select(p => p.WorkloadThreshold)
            .ToListAsync();
        Assert.Equal(new[] { 5, 5 }, thresholds);
    }
}
