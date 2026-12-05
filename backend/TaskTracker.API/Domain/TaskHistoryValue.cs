using System.Globalization;
using System.Text.RegularExpressions;

namespace TaskTracker.API.Domain
{
    public static partial class TaskHistoryValue
    {
        public static string? Name<T>(T? value) where T : struct, Enum =>
            value is T known ? CapitalsAfterTheFirst().Replace(known.ToString(), "_$1").ToUpperInvariant() : null;

        public static string? Day(DateTime? day) => day?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        public static string? Number(int? number) => number?.ToString(CultureInfo.InvariantCulture);

        [GeneratedRegex("(?<!^)([A-Z])")]
        private static partial Regex CapitalsAfterTheFirst();
    }
}
