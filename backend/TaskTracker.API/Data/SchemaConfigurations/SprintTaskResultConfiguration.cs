using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class SprintTaskResultConfiguration : IEntityTypeConfiguration<SprintTaskResult>
    {
        public void Configure(EntityTypeBuilder<SprintTaskResult> builder)
        {
            builder.ToTable("sprint_task_results");

            builder.HasKey(x => new { x.SprintId, x.TaskId });
            builder.HasIndex(x => x.TaskId);

            builder.HasOne(x => x.Sprint).WithMany(x => x.Results)
                .HasForeignKey(x => x.SprintId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Task).WithMany()
                .HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);

            builder.HasQueryFilter(x => !x.Task.IsDeleted);
        }
    }
}
