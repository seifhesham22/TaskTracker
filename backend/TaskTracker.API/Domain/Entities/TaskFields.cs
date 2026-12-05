using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Entities
{
    public sealed record TaskFields(
        string Title,
        string? Description,
        TaskPriority? Priority,
        DateTime? StartDate,
        DateTime? DueDate,
        int? StoryPoints);
}
