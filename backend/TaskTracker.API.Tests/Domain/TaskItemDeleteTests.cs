using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Tests.Domain;

public class TaskItemDeleteTests
{
    [Fact]
    public void A_new_task_is_not_deleted()
    {
        var task = new TaskItem(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Task", "V");

        Assert.False(task.IsDeleted);
        Assert.Null(task.DeletedAt);
        Assert.Null(task.DeletedById);
    }

    [Fact]
    public void Deleting_marks_the_task_deleted_by_that_user_and_keeps_its_parent()
    {
        var parentId = Guid.NewGuid();
        var task = new TaskItem(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Task", "V") { ParentTaskId = parentId };
        var userId = Guid.NewGuid();
        var before = DateTime.UtcNow;

        task.Delete(userId);

        Assert.True(task.IsDeleted);
        Assert.InRange(task.DeletedAt!.Value, before, DateTime.UtcNow);
        Assert.InRange(task.UpdatedAt!.Value, before, DateTime.UtcNow);
        Assert.Equal(userId, task.DeletedById);
        Assert.Equal(parentId, task.ParentTaskId);
    }
}
