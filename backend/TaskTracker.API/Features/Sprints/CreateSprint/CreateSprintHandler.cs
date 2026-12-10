using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Sprints.Nodes;
using TaskTracker.API.Shared.Concurrency;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Features.Sprints.CreateSprint
{
    public class CreateSprintHandler(ApplicationDbContext db, IProjectMembershipService membership)
    {
        public Task<SprintNode> HandleAsync(CreateSprintInput input, Guid userId, CancellationToken ct) =>
            db.RetryOnConflictAsync(() => CreateAsync(input, userId, ct));

        private async Task<SprintNode> CreateAsync(CreateSprintInput input, Guid userId, CancellationToken ct)
        {
            var board = await db.boards
                .Include(b => b.Project)
                .FirstOrDefaultAsync(b => b.Id == input.BoardId && !b.IsDeleted, ct);
            var role = board is null ? null : await membership.GetRoleAsync(board.ProjectId, userId, ct);

            role.EnsureCanRead($"Board '{input.BoardId}' was not found.")
                .EnsureIsOwner("Only the owner of the project can create sprints.");

            board!.Project.EnsureNotArchived();

            var sprint = new Sprint(board.ProjectId, board.Id, input.Name, input.DurationDays);
            var lowerName = sprint.Name.ToLower();

            if (await db.sprints.AnyAsync(s => s.BoardId == board.Id && s.Name.ToLower() == lowerName, ct))
                throw new BadUserInputException($"A sprint named '{sprint.Name}' already exists on this board.");

            db.sprints.Add(sprint);
            board.Project.Touch();
            await db.SaveChangesAsync(ct);

            return new SprintNode(sprint);
        }
    }
}
