using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class TaskFieldChangeConfiguration : IEntityTypeConfiguration<TaskFieldChange>
    {
        public void Configure(EntityTypeBuilder<TaskFieldChange> builder)
        {
            builder.ToTable("task_field_changes");

            builder.Property(x => x.Field).HasConversion<string>().HasMaxLength(30);

            builder.HasIndex(x => new { x.EntryId, x.Field }).IsUnique();

            builder.HasOne(x => x.Entry).WithMany(x => x.Changes)
                .HasForeignKey(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Assignee).WithMany()
                .HasForeignKey(x => x.AssigneeId).OnDelete(DeleteBehavior.SetNull);

            builder.HasQueryFilter(x => !x.Entry.Task.IsDeleted);
        }
    }
}
