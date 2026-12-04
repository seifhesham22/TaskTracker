using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace TaskTracker.API.Tests.Infrastructure;

public sealed class RunOnceAfterQuery(Func<string, bool> matches, Func<Task> change) : DbCommandInterceptor
{
    private bool _ran;

    public override async ValueTask<DbDataReader> ReaderExecutedAsync(
        DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
    {
        if (!_ran && matches(command.CommandText))
        {
            _ran = true;
            await change();
        }

        return result;
    }
}
