namespace TaskTracker.API.Domain.Entities
{
    public class SprintTaskResult
    {
        public Guid SprintId { get; private set; }
        public Sprint Sprint { get; private set; } = null!;
        public Guid TaskId { get; private set; }
        public TaskItem Task { get; private set; } = null!;
        public bool Finished { get; private set; }

        private SprintTaskResult()
        {
        }

        public SprintTaskResult(Guid sprintId, Guid taskId, bool finished)
        {
            SprintId = sprintId;
            TaskId = taskId;
            Finished = finished;
        }
    }
}
