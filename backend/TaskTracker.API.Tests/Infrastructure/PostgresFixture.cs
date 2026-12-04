using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Testcontainers.PostgreSql;
using TaskTracker.API.Data;

namespace TaskTracker.API.Tests.Infrastructure;

public class PostgresFixture : IAsyncLifetime, IDbContextFactory<ApplicationDbContext>
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17").Build();

    public string ConnectionString => _container.GetConnectionString();

    public async Task InitializeAsync()
    {
        await _container.StartAsync();

        await using var db = CreateDbContext();
        await db.Database.MigrateAsync();
    }

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    public ApplicationDbContext CreateDbContext() => new(Options().Options);

    public ApplicationDbContext CreateDbContext(IInterceptor interceptor) =>
        new(Options().AddInterceptors(interceptor).Options);

    private DbContextOptionsBuilder<ApplicationDbContext> Options() =>
        new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(ConnectionString);
}

[CollectionDefinition(nameof(PostgresCollection))]
public class PostgresCollection : ICollectionFixture<PostgresFixture>;