using HotChocolate;
using TaskTracker.API.Domain.Exceptions;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.GraphQL;

namespace TaskTracker.API.Tests.Shared;

public class DomainErrorFilterTests
{
    private readonly DomainErrorFilter _filter = new();

    [Fact]
    public void Not_found_gets_the_NOT_FOUND_code_and_its_own_message()
    {
        var error = _filter.OnError(ErrorFrom(new NotFoundException("Board 'x' was not found.")));

        Assert.Equal("NOT_FOUND", error.Code);
        Assert.Equal("Board 'x' was not found.", error.Message);
    }

    [Fact]
    public void Bad_user_input_gets_the_BAD_USER_INPUT_code_and_its_own_message()
    {
        var error = _filter.OnError(ErrorFrom(new BadUserInputException("User 'x' is not a member.")));

        Assert.Equal("BAD_USER_INPUT", error.Code);
        Assert.Equal("User 'x' is not a member.", error.Message);
    }

    [Fact]
    public void Domain_rules_get_the_BAD_USER_INPUT_code_and_their_own_message()
    {
        var error = _filter.OnError(ErrorFrom(new DomainException("Title cannot be empty or only spaces.")));

        Assert.Equal("BAD_USER_INPUT", error.Code);
        Assert.Equal("Title cannot be empty or only spaces.", error.Message);
    }

    [Fact]
    public void An_archived_project_gets_the_PROJECT_ARCHIVED_code_and_its_own_message()
    {
        const string message = "Project 'Website' is archived, so it can't change. The owner can restore it to make changes again.";

        var error = _filter.OnError(ErrorFrom(new ProjectArchivedException(message)));

        Assert.Equal("PROJECT_ARCHIVED", error.Code);
        Assert.Equal(message, error.Message);
        Assert.Null(error.Exception);
    }

    [Fact]
    public void Invalid_credentials_get_the_INVALID_CREDENTIALS_code_and_the_generic_message()
    {
        var error = _filter.OnError(ErrorFrom(new InvalidCredentialsException("Invalid email or password.")));

        Assert.Equal("INVALID_CREDENTIALS", error.Code);
        Assert.Equal("Invalid email or password.", error.Message);
    }

    [Fact]
    public void Forbidden_gets_the_AUTH_NOT_AUTHORIZED_code_and_its_own_message()
    {
        var error = _filter.OnError(ErrorFrom(new ForbiddenException("Only writers and owners of the project can add dependencies.")));

        Assert.Equal("AUTH_NOT_AUTHORIZED", error.Code);
        Assert.Equal("Only writers and owners of the project can add dependencies.", error.Message);
    }

    [Fact]
    public void Expected_errors_carry_no_exception_details()
    {
        var withDetails = ErrorFrom(new InvalidCredentialsException("Invalid email or password.")).SetExtension("exception", "stack trace");

        var error = _filter.OnError(withDetails);

        Assert.Null(error.Exception);
        Assert.False(error.Extensions?.ContainsKey("exception") ?? false);
    }

    [Fact]
    public void Incomplete_subtasks_get_the_BAD_USER_INPUT_code_and_are_listed_in_the_extensions()
    {
        var subtaskId = Guid.NewGuid();
        var exception = new IncompleteSubtasksException(
            "TES-1 can't be completed while this subtask is not done: TES-2 (Write tests).",
            [new IncompleteSubtask(subtaskId, "TES-2", "Write tests")]);

        var error = _filter.OnError(ErrorFrom(exception));

        Assert.Equal("BAD_USER_INPUT", error.Code);
        Assert.Equal(exception.Message, error.Message);
        var listed = Assert.IsType<List<Dictionary<string, object?>>>(error.Extensions!["incompleteSubtasks"]);
        var subtask = Assert.Single(listed);
        Assert.Equal(subtaskId.ToString(), subtask["id"]);
        Assert.Equal("TES-2", subtask["readableId"]);
        Assert.Equal("Write tests", subtask["title"]);
    }

    [Fact]
    public void A_blocked_task_gets_the_BAD_USER_INPUT_code_and_its_blockers_in_the_extensions()
    {
        var blockerId = Guid.NewGuid();
        var exception = new BlockedTaskException(
            "TES-2 is blocked by this unfinished task: TES-1 (Design). It can't be started until that task is done.",
            [new TaskBlocker(blockerId, "TES-1", "Design")]);

        var error = _filter.OnError(ErrorFrom(exception));

        Assert.Equal("BAD_USER_INPUT", error.Code);
        Assert.Equal(exception.Message, error.Message);
        var blockers = Assert.IsType<List<Dictionary<string, object?>>>(error.Extensions!["blockers"]);
        var blocker = Assert.Single(blockers);
        Assert.Equal(blockerId.ToString(), blocker["id"]);
        Assert.Equal("TES-1", blocker["readableId"]);
        Assert.Equal("Design", blocker["title"]);
    }

    [Fact]
    public void Other_errors_are_left_unchanged()
    {
        var original = ErrorFrom(new InvalidOperationException("Something broke"));

        var error = _filter.OnError(original);

        Assert.Same(original, error);
    }

    private static IError ErrorFrom(Exception exception) =>
        ErrorBuilder.New().SetMessage("Unexpected Execution Error").SetException(exception).Build();
}