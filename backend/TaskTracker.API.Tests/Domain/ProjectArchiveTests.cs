using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class ProjectArchiveTests
{
    private const string ArchivedMessage =
        "Project 'Website' is archived, so it can't change. The owner can restore it to make changes again.";

    [Fact]
    public void A_new_project_is_not_archived_and_can_change()
    {
        var project = new Project("Website");

        Assert.False(project.IsArchived);
        Assert.Null(project.ArchivedAt);
        project.EnsureNotArchived();
    }

    [Fact]
    public void Archive_saves_when_the_project_was_archived()
    {
        var project = new Project("Website");
        var before = DateTime.UtcNow;

        project.Archive();

        Assert.True(project.IsArchived);
        Assert.InRange(project.ArchivedAt!.Value, before, DateTime.UtcNow);
        Assert.NotNull(project.UpdatedAt);
    }

    [Fact]
    public void An_archived_project_refuses_changes_with_its_own_error()
    {
        var project = new Project("Website");
        project.Archive();

        var error = Assert.Throws<ProjectArchivedException>(project.EnsureNotArchived);

        Assert.IsAssignableFrom<DomainException>(error);
        Assert.Equal(ArchivedMessage, error.Message);
    }

    [Fact]
    public void Archiving_an_archived_project_again_keeps_the_first_time_and_changes_nothing()
    {
        var project = new Project("Website");
        project.Archive();
        var archivedAt = project.ArchivedAt;
        var updatedAt = project.UpdatedAt;

        project.Archive();

        Assert.Equal(archivedAt, project.ArchivedAt);
        Assert.Equal(updatedAt, project.UpdatedAt);
    }

    [Fact]
    public void Restore_makes_an_archived_project_active_again()
    {
        var project = new Project("Website");
        project.Archive();

        project.Restore();

        Assert.False(project.IsArchived);
        Assert.Null(project.ArchivedAt);
        project.EnsureNotArchived();
    }

    [Fact]
    public void Restoring_a_project_that_is_not_archived_changes_nothing()
    {
        var project = new Project("Website");

        project.Restore();

        Assert.False(project.IsArchived);
        Assert.Null(project.UpdatedAt);
    }

    [Fact]
    public void A_restored_project_can_be_archived_again_with_a_new_time()
    {
        var project = new Project("Website");
        project.Archive();
        var first = project.ArchivedAt!.Value;
        project.Restore();

        project.Archive();

        Assert.True(project.IsArchived);
        Assert.True(project.ArchivedAt >= first);
        Assert.Throws<ProjectArchivedException>(project.EnsureNotArchived);
    }
}
