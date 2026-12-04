using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class TaskCommentConfiguration : IEntityTypeConfiguration<TaskComment>
    {
        public void Configure(EntityTypeBuilder<TaskComment> builder)
        {
            builder.ToTable("task_comments", t =>
                t.HasCheckConstraint("CK_task_comments_Body_NotEmpty", "\"Body\" ~ '\\S'"));

            builder.Property(x => x.Body).HasMaxLength(TaskComment.BodyMaxLength);
            builder.HasIndex(x => new { x.TaskId, x.CreatedAt, x.Id });

            builder.HasOne(x => x.Task).WithMany(x => x.Comments)
                .HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Author).WithMany()
                .HasForeignKey(x => x.AuthorId).OnDelete(DeleteBehavior.Restrict);

            builder.HasQueryFilter(x => !x.Task.IsDeleted);
        }
    }
}
