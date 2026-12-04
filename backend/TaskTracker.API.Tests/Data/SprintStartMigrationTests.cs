using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Testcontainers.PostgreSql;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Tests.Data;

public class SprintStartMigrationTests : IAsyncLifetime
{
    private const string MigrationBeforeStart = "20261204161530_AddSprintPlanning";

    private static readonly Guid OpenSprint = Guid.Parse("00000000-0000-0000-0000-0000000000e1");
    private static readonly Guid LongClosedSprint = Guid.Parse("00000000-0000-0000-0000-0000000000e2");
    private static readonly Guid OneDayClosedSprint = Guid.Parse("00000000-0000-0000-0000-0000000000e3");

    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17").Build();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    [Fact]
    public async Task Gives_each_sprint_its_days_and_makes_open_sprints_planned_without_dates()
    {
        await using var db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(_container.GetConnectionString()).Options);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(MigrationBeforeStart);

        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO projects ("Id", "Name", "Key", "LastTaskNumber", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000a1', 'Start', 'STA', 0, false, now());
            INSERT INTO boards ("Id", "ProjectId", "Name", "Position", "IsArchived", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Board', 'V', false, false, now());
            INSERT INTO board_columns ("Id", "BoardId", "Name", "Category", "Color", "Position", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Backlog', 'Backlog', '#000000', 'V', now());
            INSERT INTO sprints ("Id", "ProjectId", "BoardId", "Name", "StartDate", "EndDate", "ClosedAt", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'Open', '2026-12-07T00:00:00Z', '2026-12-20T00:00:00Z', NULL, now()),
                ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'Long closed', '2026-10-01T00:00:00Z', '2026-11-14T00:00:00Z', '2026-11-14T12:00:00Z', now()),
                ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'One day closed', '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z', '2026-11-20T18:00:00Z', now());
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt", "SprintId") VALUES
                ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'In the open sprint', 'V', 'V', false, now(), '00000000-0000-0000-0000-0000000000e1');
            """);

        await migrator.MigrateAsync();

        var sprints = await db.sprints.IgnoreQueryFilters().AsNoTracking().OrderBy(s => s.Id).ToListAsync();
        var sprintOfTask = await db.Database
            .SqlQueryRaw<Guid?>("""SELECT "SprintId" AS "Value" FROM tasks""")
            .SingleAsync();

        Assert.Equal(new[] { OpenSprint, LongClosedSprint, OneDayClosedSprint }, sprints.Select(s => s.Id));
        Assert.Equal(new[] { 14, 30, 1 }, sprints.Select(s => s.DurationDays));
        Assert.Equal(new[] { SprintStatus.Planned, SprintStatus.Closed, SprintStatus.Closed }, sprints.Select(s => s.Status));
        Assert.Null(sprints[0].StartDate);
        Assert.Null(sprints[0].EndDate);
        Assert.Equal(new DateTime(2026, 10, 1, 0, 0, 0, DateTimeKind.Utc), sprints[1].StartDate);
        Assert.Equal(new DateTime(2026, 11, 14, 0, 0, 0, DateTimeKind.Utc), sprints[1].EndDate);
        Assert.Equal(new DateTime(2026, 11, 20, 0, 0, 0, DateTimeKind.Utc), sprints[2].StartDate);
        Assert.Equal(new DateTime(2026, 11, 20, 0, 0, 0, DateTimeKind.Utc), sprints[2].EndDate);
        Assert.Equal(OpenSprint, sprintOfTask);
    }
}
