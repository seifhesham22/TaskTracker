using Microsoft.EntityFrameworkCore;
using TaskTracker.API.Data;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Shared.Exceptions;
using TaskTracker.API.Shared.Membership;

namespace TaskTracker.API.Shared.Sprints
{
    public class SprintTaskLookupService(ApplicationDbContext db, IProjectMembershipService membership) : ISprintTaskLookupService
    {
        public const int MaxTasks = 100;

        public async Task<SprintTasks> GetAsync(
            Guid sprintId, IReadOnlyCollection<Guid> taskIds, Guid userId, CancellationToken ct)
        {
            var ids = taskIds.Distinct().ToList();

            if (ids.Count == 0)
                throw new BadUserInputException("Choose at least one task.");
            if (ids.Count > MaxTasks)
                throw new BadUserInputException($"You can add or remove at most {MaxTasks} tasks at once.");

            var notFound = $"Sprint '{sprintId}' was not found.";

            var sprint = await db.sprints
                .Include(s => s.Project)
                .FirstOrDefaultAsync(s => s.Id == sprintId, ct)
                ?? throw new NotFoundException(notFound);

            (await membership.GetRoleAsync(sprint.ProjectId, userId, ct))
                .EnsureCanWrite(notFound, "Only writers and owners of the project can change the tasks of a sprint.");

            sprint.Project.EnsureNotArchived();
            sprint.EnsureOpen();

            var found = await db.Set<TaskItem>()
                .Include(t => t.Project)
                .Where(t => ids.Contains(t.Id) && !t.Board.IsDeleted)
                .ToDictionaryAsync(t => t.Id, ct);

            var tasks = new List<TaskItem>(ids.Count);

            foreach (var id in ids)
            {
                var taskNotFound = $"Task '{id}' was not found.";
                var task = found.GetValueOrDefault(id) ?? throw new NotFoundException(taskNotFound);

                if (task.ProjectId != sprint.ProjectId)
                    (await membership.GetRoleAsync(task.ProjectId, userId, ct)).EnsureCanRead(taskNotFound);

                tasks.Add(task);
            }

            return new SprintTasks(sprint, tasks);
        }
    }
}
