using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class NotificationConfiguration : IEntityTypeConfiguration<Notification>
    {
        public void Configure(EntityTypeBuilder<Notification> builder)
        {
            builder.ToTable("notifications");

            builder.HasIndex(x => new { x.EventId, x.RecipientId }).IsUnique();
            builder.HasIndex(x => new { x.RecipientId, x.CreatedAt, x.Id });

            builder.HasOne(x => x.Event).WithMany(x => x.Notifications)
                .HasForeignKey(x => x.EventId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Recipient).WithMany()
                .HasForeignKey(x => x.RecipientId).OnDelete(DeleteBehavior.Cascade);
        }
    }
}
