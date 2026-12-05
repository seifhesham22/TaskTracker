using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class TaskHistoryEntryConfiguration : IEntityTypeConfiguration<TaskHistoryEntry>
    {
        public void Configure(EntityTypeBuilder<TaskHistoryEntry> builder)
        {
            builder.ToTable("task_history");

            builder.HasIndex(x => new { x.TaskId, x.CreatedAt, x.Id });
            builder.HasIndex(x => x.CreatedAt);

            builder.HasOne(x => x.Task).WithMany(x => x.History)
                .HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Actor).WithMany()
                .HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.SetNull);

            builder.HasQueryFilter(x => !x.Task.IsDeleted);
        }
    }
}
