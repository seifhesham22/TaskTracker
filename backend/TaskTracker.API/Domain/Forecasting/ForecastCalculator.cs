using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Forecasting
{
    public static class ForecastCalculator
    {
        private sealed record Plan(Guid TaskId, DateTime StartDate, DateTime DueDate, Guid? DelayedBy);

        public static ForecastResult Calculate(
            IReadOnlyList<ForecastTask> tasks, IReadOnlyList<ForecastDependency> dependencies, DateTime today)
        {
            var open = tasks.Where(t => t.Status.IsOpen()).ToList();

            if (open.Count == 0)
                return new ForecastResult(ForecastStatus.NoOpenTasks, null, null, 0, [], [], []);

            var place = open.Select((task, index) => (task.Id, index)).ToDictionary(x => x.Id, x => x.index);
            var blockers = open.ToDictionary(t => t.Id, _ => new List<Guid>());
            var dependents = open.ToDictionary(t => t.Id, _ => new List<Guid>());

            foreach (var dependency in dependencies
                .Distinct()
                .Where(d => d.BlockingTaskId != d.BlockedTaskId
                    && place.ContainsKey(d.BlockingTaskId)
                    && place.ContainsKey(d.BlockedTaskId))
                .OrderBy(d => place[d.BlockingTaskId]))
            {
                blockers[dependency.BlockedTaskId].Add(dependency.BlockingTaskId);
                dependents[dependency.BlockingTaskId].Add(dependency.BlockedTaskId);
            }

            var plans = PlanInDependencyOrder(open, place, blockers, dependents);

            var missing = open
                .Where(t => t.StartDate is null || t.DueDate is null)
                .Select(t => new MissingTaskDates(t.Id, MissingFields(t)))
                .ToList();

            var overdue = open
                .Where(t => t.DueDate < today)
                .Select(t => t.Id)
                .ToList();

            var delays = open
                .Select(t => plans.GetValueOrDefault(t.Id))
                .OfType<Plan>()
                .Where(p => p.DelayedBy is not null)
                .Select(p => new TaskDelay(p.TaskId, p.DelayedBy!.Value, p.StartDate, p.DueDate))
                .ToList();

            if (missing.Count > 0)
                return new ForecastResult(ForecastStatus.Incomplete, null, null, open.Count, missing, overdue, delays);

            var last = open
                .Select(t => plans[t.Id])
                .Aggregate((latest, plan) => plan.DueDate > latest.DueDate ? plan : latest);

            return new ForecastResult(ForecastStatus.Calculated, last.DueDate, last.TaskId, open.Count, missing, overdue, delays);
        }

        private static Dictionary<Guid, Plan> PlanInDependencyOrder(
            List<ForecastTask> open,
            Dictionary<Guid, int> place,
            Dictionary<Guid, List<Guid>> blockers,
            Dictionary<Guid, List<Guid>> dependents)
        {
            var byId = open.ToDictionary(t => t.Id);
            var waiting = open.ToDictionary(t => t.Id, t => blockers[t.Id].Count);
            var ready = new PriorityQueue<Guid, int>();
            var resolved = new HashSet<Guid>();
            var plans = new Dictionary<Guid, Plan>();

            foreach (var task in open.Where(t => waiting[t.Id] == 0))
                ready.Enqueue(task.Id, place[task.Id]);

            while (resolved.Count < open.Count)
            {
                if (!ready.TryDequeue(out var id, out _))
                    id = open.First(t => !resolved.Contains(t.Id)).Id;

                if (!resolved.Add(id))
                    continue;

                if (PlanTask(byId[id], blockers[id], plans, resolved) is { } plan)
                    plans[id] = plan;

                foreach (var dependent in dependents[id])
                    if (--waiting[dependent] == 0)
                        ready.Enqueue(dependent, place[dependent]);
            }

            return plans;
        }

        private static Plan? PlanTask(
            ForecastTask task, List<Guid> blockerIds, Dictionary<Guid, Plan> plans, HashSet<Guid> resolved)
        {
            if (task.StartDate is not DateTime start || task.DueDate is not DateTime due)
                return null;

            var startDate = start;
            Guid? delayedBy = null;

            foreach (var blockerId in blockerIds)
            {
                if (!resolved.Contains(blockerId))
                    continue;

                if (!plans.TryGetValue(blockerId, out var blocker))
                    return null;

                var free = blocker.DueDate.AddDays(1);
                if (free > startDate)
                {
                    startDate = free;
                    delayedBy = blockerId;
                }
            }

            return new Plan(task.Id, startDate, startDate + (due - start), delayedBy);
        }

        private static IReadOnlyList<TaskDateField> MissingFields(ForecastTask task)
        {
            var missing = new List<TaskDateField>(2);

            if (task.StartDate is null)
                missing.Add(TaskDateField.StartDate);
            if (task.DueDate is null)
                missing.Add(TaskDateField.DueDate);

            return missing;
        }
    }
}
