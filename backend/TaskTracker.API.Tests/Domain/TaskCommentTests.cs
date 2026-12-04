using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Domain.Exceptions;

namespace TaskTracker.API.Tests.Domain;

public class TaskCommentTests
{
    [Fact]
    public void A_comment_added_to_a_task_belongs_to_that_task_and_keeps_its_author_and_the_server_time()
    {
        var task = NewTask();
        var authorId = Guid.NewGuid();
        var before = DateTime.UtcNow;

        var comment = task.AddComment(authorId, "Looks good to me");

        Assert.Same(comment, Assert.Single(task.Comments));
        Assert.Equal(task.Id, comment.TaskId);
        Assert.Equal(authorId, comment.AuthorId);
        Assert.Equal("Looks good to me", comment.Body);
        Assert.InRange(comment.CreatedAt, before, DateTime.UtcNow);
        Assert.Equal(DateTimeKind.Utc, comment.CreatedAt.Kind);
        Assert.NotEqual(Guid.Empty, comment.Id);
    }

    [Fact]
    public void A_task_keeps_every_comment_in_the_order_they_were_added()
    {
        var task = NewTask();

        var first = task.AddComment(Guid.NewGuid(), "First");
        var second = task.AddComment(Guid.NewGuid(), "Second");

        Assert.Equal(new[] { first, second }, task.Comments);
    }

    [Fact]
    public void Spaces_and_line_breaks_around_the_text_are_removed_but_the_lines_inside_stay()
    {
        var comment = NewTask().AddComment(Guid.NewGuid(), "\n  First line\n\n  Second line  \r\n\t");

        Assert.Equal("First line\n\n  Second line", comment.Body);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\n\t \r\n")]
    public void Refuses_an_empty_comment_or_one_with_only_spaces_and_the_task_keeps_no_comment(string body)
    {
        var task = NewTask();

        var error = Assert.Throws<DomainException>(() => task.AddComment(Guid.NewGuid(), body));

        Assert.Equal("Comment cannot be empty or only spaces.", error.Message);
        Assert.Empty(task.Comments);
    }

    [Fact]
    public void A_comment_can_have_10000_characters()
    {
        var body = new string('x', TaskComment.BodyMaxLength);

        var comment = NewTask().AddComment(Guid.NewGuid(), $"  {body}  ");

        Assert.Equal(body, comment.Body);
    }

    [Fact]
    public void Refuses_a_comment_longer_than_10000_characters_and_the_task_keeps_no_comment()
    {
        var task = NewTask();

        var error = Assert.Throws<DomainException>(() =>
            task.AddComment(Guid.NewGuid(), new string('x', TaskComment.BodyMaxLength + 1)));

        Assert.Equal("Comment cannot be longer than 10000 characters.", error.Message);
        Assert.Empty(task.Comments);
    }

    private static TaskItem NewTask() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Login page", "V");
}
