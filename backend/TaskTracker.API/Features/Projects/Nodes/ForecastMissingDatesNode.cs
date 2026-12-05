using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ForecastMissingDates")]
    public sealed record ForecastMissingDatesNode(TaskNode Task, IReadOnlyList<TaskDateField> Missing);
}
