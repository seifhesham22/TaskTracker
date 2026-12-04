using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class NormalizeTaskDatesToDays : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE tasks
                SET "StartDate" = date_trunc('day', "StartDate", 'UTC'),
                    "DueDate" = date_trunc('day', "DueDate", 'UTC')
                WHERE "StartDate" <> date_trunc('day', "StartDate", 'UTC')
                   OR "DueDate" <> date_trunc('day', "DueDate", 'UTC');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {

        }
    }
}
