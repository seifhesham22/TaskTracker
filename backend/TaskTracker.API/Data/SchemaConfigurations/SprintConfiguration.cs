using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Data.SchemaConfigurations
{
    public class SprintConfiguration : IEntityTypeConfiguration<Sprint>
    {
        public void Configure(EntityTypeBuilder<Sprint> builder)
        {
            builder.ToTable("sprints", t =>
            {
                t.HasCheckConstraint("CK_sprints_Name_NotEmpty", "length(trim(\"Name\")) > 0");
                t.HasCheckConstraint("CK_sprints_EndDate_NotBeforeStartDate", "\"EndDate\" >= \"StartDate\"");
                t.HasCheckConstraint("CK_sprints_DurationDays_Range", $"\"DurationDays\" BETWEEN 1 AND {Sprint.MaxDurationDays}");
                t.HasCheckConstraint("CK_sprints_Dates_SetTogether", "(\"StartDate\" IS NULL) = (\"EndDate\" IS NULL)");
                t.HasCheckConstraint("CK_sprints_Closed_OnlyAfterStart", "\"ClosedAt\" IS NULL OR \"StartDate\" IS NOT NULL");
            });

            builder.Property(x => x.Name).HasMaxLength(Sprint.NameMaxLength);
            builder.HasIndex(x => new { x.ProjectId, x.StartDate });
            builder.HasIndex(x => new { x.BoardId, x.StartDate });
            builder.HasIndex(x => x.BoardId, "IX_sprints_BoardId_Active")
                .IsUnique()
                .HasFilter("\"StartDate\" IS NOT NULL AND \"ClosedAt\" IS NULL");

            builder.HasOne(x => x.Project).WithMany()
                .HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.Board).WithMany()
                .HasForeignKey(x => new { x.ProjectId, x.BoardId })
                .HasPrincipalKey(x => new { x.ProjectId, x.Id })
                .OnDelete(DeleteBehavior.Cascade);

            builder.HasOne(x => x.ClosedBy).WithMany()
                .HasForeignKey(x => x.ClosedById).OnDelete(DeleteBehavior.SetNull);

            builder.HasQueryFilter(x => !x.Project.IsDeleted && !x.Board.IsDeleted);
        }
    }
}
