using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Forecasting
{
    public static class ForecastCalculator
    {
        public static ForecastResult Calculate(
            IReadOnlyList<ForecastTask> tasks, IReadOnlyList<ForecastDependency> dependencies, DateTime today)
        {
            var remaining = tasks.Where(t => t.Status.IsOpen()).DistinctBy(t => t.Id).ToList();

            if (remaining.Count == 0)
                return new ForecastResult(ForecastStatus.NoRemainingWork, null, null, 0, null, [], [], [], []);

            var missingDueDates = remaining.Where(t => t.DueDate is null).Select(t => t.Id).ToList();
            var overdue = remaining.Where(t => t.DueDate < today).Select(t => t.Id).ToList();
            var conflicts = FindConflicts(remaining, dependencies);

            if (missingDueDates.Count > 0)
                return new ForecastResult(
                    ForecastStatus.Incomplete,
                    null,
                    null,
                    remaining.Count,
                    ForecastIncompleteReason.MissingDueDate,
                    Warnings(false, overdue, conflicts),
                    missingDueDates,
                    overdue,
                    conflicts);

            var last = remaining.Aggregate((latest, task) => task.DueDate > latest.DueDate ? task : latest);
            var plannedFinish = last.DueDate!.Value;

            return new ForecastResult(
                ForecastStatus.Calculated,
                plannedFinish,
                last.Id,
                remaining.Count,
                null,
                Warnings(plannedFinish < today, overdue, conflicts),
                missingDueDates,
                overdue,
                conflicts);
        }

        private static List<DependencyConflict> FindConflicts(
            List<ForecastTask> remaining, IReadOnlyList<ForecastDependency> dependencies)
        {
            var place = remaining.Select((task, index) => (task, index)).ToDictionary(x => x.task.Id);
            var conflicts = new List<(int BlockedPlace, int BlockingPlace, DependencyConflict Conflict)>();

            foreach (var dependency in dependencies.Distinct())
            {
                if (dependency.BlockingTaskId == dependency.BlockedTaskId
                    || !place.TryGetValue(dependency.BlockingTaskId, out var blocking)
                    || !place.TryGetValue(dependency.BlockedTaskId, out var blocked))
                    continue;

                if (blocking.task.DueDate is DateTime blockerDue
                    && blocked.task.StartDate is DateTime blockedStart
                    && blockedStart <= blockerDue)
                {
                    var overlapEnd = blocked.task.DueDate < blockerDue ? blocked.task.DueDate.Value : blockerDue;
                    conflicts.Add((blocked.index, blocking.index, new DependencyConflict(
                        dependency.BlockingTaskId, dependency.BlockedTaskId, (overlapEnd - blockedStart).Days + 1)));
                }
            }

            return conflicts
                .OrderBy(c => c.BlockedPlace)
                .ThenBy(c => c.BlockingPlace)
                .Select(c => c.Conflict)
                .ToList();
        }

        private static IReadOnlyList<ForecastWarning> Warnings(
            bool plannedFinishInPast, List<Guid> overdue, List<DependencyConflict> conflicts)
        {
            var warnings = new List<ForecastWarning>(3);

            if (plannedFinishInPast)
                warnings.Add(ForecastWarning.PlannedFinishInPast);
            if (overdue.Count > 0)
                warnings.Add(ForecastWarning.OverdueTasks);
            if (conflicts.Count > 0)
                warnings.Add(ForecastWarning.DependencyConflicts);

            return warnings;
        }
    }
}
