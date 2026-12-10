using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Testcontainers.PostgreSql;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Tests.Data;

public class TaskDescriptionLimitMigrationTests : IAsyncLifetime
{
    private const string MigrationBeforeLimit = "20261205111506_AddProjectArchive";

    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17").Build();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    [Fact]
    public async Task Cuts_saved_descriptions_longer_than_10000_characters_and_keeps_the_others()
    {
        await using var db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(_container.GetConnectionString()).Options);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(MigrationBeforeLimit);

        var tooLong = string.Concat(Enumerable.Repeat("0123456789", 1200));
        var atTheLimit = new string('x', TaskItem.DescriptionMaxLength);
        var withEscapes = "Line one\n\"Quoted\" \\ caf\u00e9 \ud83d\ude00";

        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO projects ("Id", "Name", "Key", "LastTaskNumber", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000a1', 'Descriptions', 'DES', 0, false, now());
            INSERT INTO boards ("Id", "ProjectId", "Name", "Position", "IsArchived", "IsDeleted", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Board', 'V', false, false, now());
            INSERT INTO board_columns ("Id", "BoardId", "Name", "Category", "Color", "Position", "CreatedAt") VALUES
                ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Backlog', 'Backlog', '#000000', 'V', now());
            """);
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO tasks ("Id", "ProjectId", "BoardId", "ColumnId", "Title", "Position", "Rank", "IsDeleted", "CreatedAt", "DescriptionJson") VALUES
                ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Too long', 'V', 'V', false, now(), {0}::jsonb),
                ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'At the limit', 'W', 'W', false, now(), {1}::jsonb),
                ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'With escapes', 'X', 'X', false, now(), {2}::jsonb),
                ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Without', 'Y', 'Y', false, now(), NULL),
                ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Deleted and too long', 'Z', 'Z', true, now(), {0}::jsonb);
            """, JsonSerializer.Serialize(tooLong), JsonSerializer.Serialize(atTheLimit), JsonSerializer.Serialize(withEscapes));

        await migrator.MigrateAsync();

        var tasks = await db.Set<TaskItem>().IgnoreQueryFilters().AsNoTracking().OrderBy(t => t.Id).ToListAsync();

        Assert.Equal(
            new[] { tooLong[..TaskItem.DescriptionMaxLength], atTheLimit, withEscapes, null, tooLong[..TaskItem.DescriptionMaxLength] },
            tasks.Select(t => t.GetDescription()));
    }
}
