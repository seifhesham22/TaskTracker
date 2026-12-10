using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class LimitTaskDescriptionLength : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE tasks
                SET "DescriptionJson" = to_jsonb(left("DescriptionJson" #>> '{}', 10000))
                WHERE length("DescriptionJson" #>> '{}') > 10000;
                """);

            migrationBuilder.AddCheckConstraint(
                name: "CK_tasks_Description_MaxLength",
                table: "tasks",
                sql: "length(\"DescriptionJson\" #>> '{}') <= 10000");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_tasks_Description_MaxLength",
                table: "tasks");
        }
    }
}
