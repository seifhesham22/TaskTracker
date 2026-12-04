using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddWorkloadThreshold : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "WorkloadThreshold",
                table: "projects",
                type: "integer",
                nullable: false,
                defaultValue: 5);

            migrationBuilder.AddCheckConstraint(
                name: "CK_projects_WorkloadThreshold_Range",
                table: "projects",
                sql: "\"WorkloadThreshold\" BETWEEN 1 AND 100");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_projects_WorkloadThreshold_Range",
                table: "projects");

            migrationBuilder.DropColumn(
                name: "WorkloadThreshold",
                table: "projects");
        }
    }
}
