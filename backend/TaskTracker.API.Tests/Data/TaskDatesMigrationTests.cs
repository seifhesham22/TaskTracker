using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Testcontainers.PostgreSql;
using TaskTracker.API.Data;

namespace TaskTracker.API.Tests.Data;

public class TaskDatesMigrationTests : IAsyncLifetime
{
    private const string MigrationBeforeDays = "20261121164231_AddTaskRank";

    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17").Build();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    [Fact]
    public async Task Saved_dates_with_a_time_become_their_UTC_day_at_midnight()
    {
        await using var db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(_container.GetConnectionString()).Options);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(MigrationBeforeDays);

        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO projects ("Id", "Name", "Key", "LastTaskNumber", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000a1', 'Dates', 'DAY', 0, false, now());
            INSERT INTO boards ("Id", "ProjectId", "Name", "Position", "IsArchived", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Board', 'V', false, false, now());
            INSERT INTO board_columns ("Id", "BoardId", "Name", "Category", "Color", "Position", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Backlog', 'Backlog', '#000000', 'V', now());
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "IsDeleted", "CreatedAt", "StartDate", "DueDate") VALUES
                ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'With times', 'V', false, now(), '2026-11-05 15:30:00+00', '2026-11-07 23:59:00+00'),
                ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Only a due date', 'W', false, now(), NULL, '2026-11-09 08:00:00+00'),
                ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Already days', 'X', false, now(), '2026-11-02 00:00:00+00', NULL),
                ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Deleted', 'Y', true, now(), '2026-11-03 12:00:00+00', '2026-11-04 12:00:00+00');
            """);

        await migrator.MigrateAsync();

        var starts = await db.Database
            .SqlQueryRaw<DateTime?>("""SELECT "StartDate" AS "Value" FROM tasks ORDER BY "Id" """)
            .ToListAsync();
        var dues = await db.Database
            .SqlQueryRaw<DateTime?>("""SELECT "DueDate" AS "Value" FROM tasks ORDER BY "Id" """)
            .ToListAsync();

        Assert.Equal(new DateTime?[] { Day(5), null, Day(2), Day(3) }, starts);
        Assert.Equal(new DateTime?[] { Day(7), Day(9), null, Day(4) }, dues);
    }

    private static DateTime Day(int november) => new(2026, 11, november, 0, 0, 0, DateTimeKind.Utc);
}
