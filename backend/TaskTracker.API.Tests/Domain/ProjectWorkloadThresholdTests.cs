using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class ProjectWorkloadThresholdTests
{
    [Fact]
    public void A_new_project_starts_with_a_threshold_of_5()
    {
        var project = new Project("Website");

        Assert.Equal(5, project.WorkloadThreshold);
        Assert.Equal(Project.DefaultWorkloadThreshold, project.WorkloadThreshold);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(7)]
    [InlineData(100)]
    public void The_threshold_can_be_set_from_1_to_100(int threshold)
    {
        var project = new Project("Website");

        project.SetWorkloadThreshold(threshold);

        Assert.Equal(threshold, project.WorkloadThreshold);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(101)]
    [InlineData(int.MinValue)]
    [InlineData(int.MaxValue)]
    public void A_threshold_outside_1_to_100_is_refused_and_the_old_one_stays(int threshold)
    {
        var project = new Project("Website");
        project.SetWorkloadThreshold(8);

        var error = Assert.Throws<DomainException>(() => project.SetWorkloadThreshold(threshold));

        Assert.Equal("Workload threshold must be between 1 and 100 open tasks.", error.Message);
        Assert.Equal(8, project.WorkloadThreshold);
    }

    [Theory]
    [InlineData(5, 0, false)]
    [InlineData(5, 4, false)]
    [InlineData(5, 5, false)]
    [InlineData(5, 6, true)]
    [InlineData(1, 1, false)]
    [InlineData(1, 2, true)]
    [InlineData(100, 100, false)]
    [InlineData(100, 101, true)]
    public void A_member_is_overloaded_only_with_more_open_tasks_than_the_threshold(int threshold, int openTasks, bool overloaded)
    {
        var project = new Project("Website");
        project.SetWorkloadThreshold(threshold);

        Assert.Equal(overloaded, project.IsOverloaded(openTasks));
    }
}
