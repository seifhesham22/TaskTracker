using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Testcontainers.PostgreSql;
using TaskTracker.API.Data;

namespace TaskTracker.API.Tests.Data;

public class SprintPlanningMigrationTests : IAsyncLifetime
{
    private const string MigrationBeforePlanning = "20261204150723_AddSprints";

    private static readonly Guid FirstBoard = Guid.Parse("00000000-0000-0000-0000-0000000000b1");
    private static readonly Guid Sprint1 = Guid.Parse("00000000-0000-0000-0000-0000000000e1");

    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17").Build();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    [Fact]
    public async Task Puts_each_sprint_on_the_first_board_of_its_project_and_clears_what_breaks_the_new_rules()
    {
        await using var db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(_container.GetConnectionString()).Options);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(MigrationBeforePlanning);

        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO projects ("Id", "Name", "Key", "LastTaskNumber", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000a1', 'Planning', 'PLN', 0, false, now());
            INSERT INTO boards ("Id", "ProjectId", "Name", "Position", "IsArchived", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000a1', 'Deleted board', 'A', false, true, now()),
                ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'First board', 'V', false, false, now()),
                ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', 'Second board', 'l', false, false, now());
            INSERT INTO board_columns ("Id", "BoardId", "Name", "Category", "Color", "Position", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Backlog', 'Backlog', '#000000', 'V', now()),
                ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b2', 'Backlog', 'Backlog', '#000000', 'V', now());
            INSERT INTO sprints ("Id", "ProjectId", "Name", "StartDate", "EndDate", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Sprint 1', '2026-12-07', '2026-12-20', now());
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "ParentTaskId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt", "StoryPoints", "SprintId") VALUES
                ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', NULL, 'On the sprint board', 'V', 'V', false, now(), 5, '00000000-0000-0000-0000-0000000000e1'),
                ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c2', NULL, 'On another board', 'W', 'W', false, now(), NULL, '00000000-0000-0000-0000-0000000000e1'),
                ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 'Subtask', 'X', 'X', false, now(), 3, '00000000-0000-0000-0000-0000000000e1'),
                ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', NULL, 'Too many points', 'Y', 'Y', false, now(), 150, NULL),
                ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', NULL, 'Zero points', 'Z', 'Z', false, now(), 0, NULL);
            """);

        await migrator.MigrateAsync();

        var boardOfSprint = await db.Database
            .SqlQueryRaw<Guid>("""SELECT "BoardId" AS "Value" FROM sprints""")
            .SingleAsync();
        var sprints = await db.Database
            .SqlQueryRaw<Guid?>("""SELECT "SprintId" AS "Value" FROM tasks ORDER BY "Id" """)
            .ToListAsync();
        var storyPoints = await db.Database
            .SqlQueryRaw<int?>("""SELECT "StoryPoints" AS "Value" FROM tasks ORDER BY "Id" """)
            .ToListAsync();

        Assert.Equal(FirstBoard, boardOfSprint);
        Assert.Equal(new Guid?[] { Sprint1, null, Sprint1, null, null }, sprints);
        Assert.Equal(new int?[] { 5, null, 3, null, 0 }, storyPoints);
    }
}
