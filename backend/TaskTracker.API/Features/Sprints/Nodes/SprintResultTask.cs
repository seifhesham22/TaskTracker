using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Sprints.Nodes
{
    public sealed record SprintResultTask(bool Finished, TaskNode Task);
}
