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
            var project = await db.projects.FirstOrDefaultAsync(p => p.Id == input.ProjectId, ct);
            var role = project is null ? null : await membership.GetRoleAsync(input.ProjectId, userId, ct);

            role.EnsureCanRead($"Project '{input.ProjectId}' was not found.")
                .EnsureIsOwner("Only the owner of the project can create sprints.");

            var sprint = new Sprint(input.ProjectId, input.Name, input.StartDate, input.EndDate);
            var lowerName = sprint.Name.ToLower();

            if (await db.sprints.AnyAsync(s => s.ProjectId == input.ProjectId && s.Name.ToLower() == lowerName, ct))
                throw new BadUserInputException($"A sprint named '{sprint.Name}' already exists in this project.");

            db.sprints.Add(sprint);
            project!.Touch();
            await db.SaveChangesAsync(ct);

            return new SprintNode(sprint);
        }
    }
}
