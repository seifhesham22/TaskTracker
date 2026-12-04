using TaskTracker.API.Data.DataLoaders;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Sprints.Nodes
{
    [GraphQLName("Sprint")]
    public sealed class SprintNode(Sprint sprint)
    {
        public Guid Id => sprint.Id;
        public Guid ProjectId => sprint.ProjectId;
        public Guid BoardId => sprint.BoardId;
        public string Name => sprint.Name;
        public int DurationDays => sprint.DurationDays;
        public DateTime? StartDate => sprint.StartDate;
        public DateTime? EndDate => sprint.EndDate;
        public SprintStatus Status => sprint.Status;
        public DateTime? ClosedAt => sprint.ClosedAt;

        public async Task<TaskNode[]> GetTasksAsync(TasksBySprintIdDataLoader loader, CancellationToken ct)
            => await loader.LoadAsync(sprint.Id, ct) ?? [];

        public async Task<int> GetTotalStoryPointsAsync(TasksBySprintIdDataLoader loader, CancellationToken ct)
            => (await GetTasksAsync(loader, ct)).Sum(t => t.StoryPoints ?? 0);

        public Task<TaskNode[]> GetFinishedTasksAsync(SprintResultsBySprintIdDataLoader loader, CancellationToken ct)
            => ResultsAsync(loader, finished: true, ct);

        public Task<TaskNode[]> GetUnfinishedTasksAsync(SprintResultsBySprintIdDataLoader loader, CancellationToken ct)
            => ResultsAsync(loader, finished: false, ct);

        private async Task<TaskNode[]> ResultsAsync(SprintResultsBySprintIdDataLoader loader, bool finished, CancellationToken ct)
            => (await loader.LoadAsync(sprint.Id, ct) ?? [])
                .Where(r => r.Finished == finished)
                .Select(r => r.Task)
                .ToArray();
    }
}
