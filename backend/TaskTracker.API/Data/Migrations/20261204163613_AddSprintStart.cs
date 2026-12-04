using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSprintStart : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<DateTime>(
                name: "StartDate",
                table: "sprints",
                type: "timestamp with time zone",
                nullable: true,
                oldClrType: typeof(DateTime),
                oldType: "timestamp with time zone");

            migrationBuilder.AlterColumn<DateTime>(
                name: "EndDate",
                table: "sprints",
                type: "timestamp with time zone",
                nullable: true,
                oldClrType: typeof(DateTime),
                oldType: "timestamp with time zone");

            migrationBuilder.AddColumn<int>(
                name: "DurationDays",
                table: "sprints",
                type: "integer",
                nullable: true);

            migrationBuilder.Sql("""
                UPDATE sprints
                SET "DurationDays" = LEAST(("EndDate" AT TIME ZONE 'UTC')::date - ("StartDate" AT TIME ZONE 'UTC')::date + 1, 30);

                UPDATE sprints
                SET "StartDate" = NULL, "EndDate" = NULL
                WHERE "ClosedAt" IS NULL;
                """);

            migrationBuilder.AlterColumn<int>(
                name: "DurationDays",
                table: "sprints",
                type: "integer",
                nullable: false,
                oldClrType: typeof(int),
                oldType: "integer",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_sprints_BoardId_Active",
                table: "sprints",
                column: "BoardId",
                unique: true,
                filter: "\"StartDate\" IS NOT NULL AND \"ClosedAt\" IS NULL");

            migrationBuilder.AddCheckConstraint(
                name: "CK_sprints_Closed_OnlyAfterStart",
                table: "sprints",
                sql: "\"ClosedAt\" IS NULL OR \"StartDate\" IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "CK_sprints_Dates_SetTogether",
                table: "sprints",
                sql: "(\"StartDate\" IS NULL) = (\"EndDate\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "CK_sprints_DurationDays_Range",
                table: "sprints",
                sql: "\"DurationDays\" BETWEEN 1 AND 30");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_sprints_BoardId_Active",
                table: "sprints");

            migrationBuilder.DropCheckConstraint(
                name: "CK_sprints_Closed_OnlyAfterStart",
                table: "sprints");

            migrationBuilder.DropCheckConstraint(
                name: "CK_sprints_Dates_SetTogether",
                table: "sprints");

            migrationBuilder.DropCheckConstraint(
                name: "CK_sprints_DurationDays_Range",
                table: "sprints");

            migrationBuilder.Sql("""
                UPDATE sprints
                SET "StartDate" = date_trunc('day', "CreatedAt", 'UTC'),
                    "EndDate" = date_trunc('day', "CreatedAt", 'UTC') + ("DurationDays" - 1) * interval '1 day'
                WHERE "StartDate" IS NULL;
                """);

            migrationBuilder.DropColumn(
                name: "DurationDays",
                table: "sprints");

            migrationBuilder.AlterColumn<DateTime>(
                name: "StartDate",
                table: "sprints",
                type: "timestamp with time zone",
                nullable: false,
                defaultValue: new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified),
                oldClrType: typeof(DateTime),
                oldType: "timestamp with time zone",
                oldNullable: true);

            migrationBuilder.AlterColumn<DateTime>(
                name: "EndDate",
                table: "sprints",
                type: "timestamp with time zone",
                nullable: false,
                defaultValue: new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified),
                oldClrType: typeof(DateTime),
                oldType: "timestamp with time zone",
                oldNullable: true);
        }
    }
}
