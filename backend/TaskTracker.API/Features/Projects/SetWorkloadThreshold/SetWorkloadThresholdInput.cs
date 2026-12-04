namespace TaskTracker.API.Features.Projects.SetWorkloadThreshold
{
    public record SetWorkloadThresholdInput(Guid ProjectId, int Threshold);
}
