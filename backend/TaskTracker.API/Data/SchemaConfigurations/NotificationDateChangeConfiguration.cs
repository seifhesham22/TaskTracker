using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class NotificationDateChangeConfiguration : IEntityTypeConfiguration<NotificationDateChange>
    {
        public void Configure(EntityTypeBuilder<NotificationDateChange> builder)
        {
            builder.ToTable("notification_date_changes");

            builder.Property(x => x.Field).HasConversion<string>().HasMaxLength(20);

            builder.HasIndex(x => new { x.EventId, x.Field }).IsUnique();

            builder.HasOne(x => x.Event).WithMany(x => x.DateChanges)
                .HasForeignKey(x => x.EventId).OnDelete(DeleteBehavior.Cascade);
        }
    }
}
