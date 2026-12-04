using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("StatusCount")]
    public sealed record StatusCountNode(ColumnCategory Status, int Count, int SubtaskCount, double Percent);
}
