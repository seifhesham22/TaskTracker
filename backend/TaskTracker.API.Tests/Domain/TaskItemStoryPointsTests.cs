using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class TaskItemStoryPointsTests
{
    [Theory]
    [InlineData(0)]
    [InlineData(5)]
    [InlineData(100)]
    public void A_task_keeps_story_points_from_0_to_100(int storyPoints)
    {
        var task = NewTask();

        task.SetStoryPoints(storyPoints);

        Assert.Equal(storyPoints, task.StoryPoints);
    }

    [Fact]
    public void Null_clears_the_story_points()
    {
        var task = NewTask();
        task.SetStoryPoints(8);

        task.SetStoryPoints(null);

        Assert.Null(task.StoryPoints);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(101)]
    public void Story_points_outside_0_to_100_are_refused_and_nothing_changes(int storyPoints)
    {
        var task = NewTask();
        task.SetStoryPoints(8);

        var error = Assert.Throws<DomainException>(() => task.SetStoryPoints(storyPoints));

        Assert.Equal("Story points must be between 0 and 100.", error.Message);
        Assert.Equal(8, task.StoryPoints);
    }

    [Fact]
    public void A_subtask_has_story_points_like_any_task()
    {
        var subtask = NewTask();
        subtask.ParentTaskId = Guid.NewGuid();

        subtask.SetStoryPoints(3);

        Assert.Equal(3, subtask.StoryPoints);
    }

    private static TaskItem NewTask() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Task", "V");
}
