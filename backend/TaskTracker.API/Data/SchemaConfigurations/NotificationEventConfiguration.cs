using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class NotificationEventConfiguration : IEntityTypeConfiguration<NotificationEvent>
    {
        public void Configure(EntityTypeBuilder<NotificationEvent> builder)
        {
            builder.ToTable("notification_events");

            builder.Property(x => x.Type).HasConversion<string>().HasMaxLength(40);

            builder.HasOne<Project>().WithMany()
                .HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne<TaskItem>().WithMany()
                .HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Actor).WithMany()
                .HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.SetNull);
        }
    }
}
