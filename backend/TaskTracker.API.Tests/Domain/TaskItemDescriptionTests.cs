using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class TaskItemDescriptionTests
{
    [Fact]
    public void A_description_can_have_10000_characters_without_the_spaces_around_it()
    {
        var description = new string('x', TaskItem.DescriptionMaxLength);
        var task = NewTask();

        task.SetDescription($"  {description}\n ");

        Assert.Equal(description, task.GetDescription());
    }

    [Fact]
    public void A_description_longer_than_10000_characters_is_refused_and_nothing_changes()
    {
        var task = NewTask();
        task.SetDescription("Saved description");

        var error = Assert.Throws<DomainException>(() =>
            task.SetDescription(new string('x', TaskItem.DescriptionMaxLength + 1)));

        Assert.Equal("Description cannot be longer than 10000 characters.", error.Message);
        Assert.Equal("Saved description", task.GetDescription());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  \n ")]
    public void A_missing_or_blank_description_clears_it(string? description)
    {
        var task = NewTask();
        task.SetDescription("Saved description");

        task.SetDescription(description);

        Assert.Null(task.GetDescription());
        Assert.Null(task.DescriptionJson);
    }

    private static TaskItem NewTask() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Task", "V");
}
