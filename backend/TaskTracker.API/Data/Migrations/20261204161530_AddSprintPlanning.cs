using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSprintPlanning : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_tasks_sprints_SprintId",
                table: "tasks");

            migrationBuilder.DropIndex(
                name: "IX_boards_ProjectId",
                table: "boards");

            migrationBuilder.AddColumn<Guid>(
                name: "BoardId",
                table: "sprints",
                type: "uuid",
                nullable: true);

            migrationBuilder.Sql("""
                UPDATE sprints AS s
                SET "BoardId" = (
                    SELECT b."Id" FROM boards AS b
                    WHERE b."ProjectId" = s."ProjectId"
                    ORDER BY b."IsDeleted", b."Position" COLLATE "C", b."Id"
                    LIMIT 1);

                UPDATE tasks AS t
                SET "SprintId" = NULL
                WHERE t."SprintId" IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM sprints AS s
                      WHERE s."Id" = t."SprintId" AND s."BoardId" = t."BoardId");

                UPDATE tasks
                SET "StoryPoints" = NULL
                WHERE "StoryPoints" NOT BETWEEN 0 AND 100;
                """);

            migrationBuilder.AlterColumn<Guid>(
                name: "BoardId",
                table: "sprints",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AddUniqueConstraint(
                name: "AK_sprints_BoardId_Id",
                table: "sprints",
                columns: new[] { "BoardId", "Id" });

            migrationBuilder.AddUniqueConstraint(
                name: "AK_boards_ProjectId_Id",
                table: "boards",
                columns: new[] { "ProjectId", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_tasks_BoardId_SprintId",
                table: "tasks",
                columns: new[] { "BoardId", "SprintId" });

            migrationBuilder.AddCheckConstraint(
                name: "CK_tasks_StoryPoints_Range",
                table: "tasks",
                sql: "\"StoryPoints\" BETWEEN 0 AND 100");

            migrationBuilder.CreateIndex(
                name: "IX_sprints_BoardId_StartDate",
                table: "sprints",
                columns: new[] { "BoardId", "StartDate" });

            migrationBuilder.CreateIndex(
                name: "IX_sprints_ProjectId_BoardId",
                table: "sprints",
                columns: new[] { "ProjectId", "BoardId" });

            migrationBuilder.AddForeignKey(
                name: "FK_sprints_boards_ProjectId_BoardId",
                table: "sprints",
                columns: new[] { "ProjectId", "BoardId" },
                principalTable: "boards",
                principalColumns: new[] { "ProjectId", "Id" },
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_tasks_sprints_BoardId_SprintId",
                table: "tasks",
                columns: new[] { "BoardId", "SprintId" },
                principalTable: "sprints",
                principalColumns: new[] { "BoardId", "Id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_sprints_boards_ProjectId_BoardId",
                table: "sprints");

            migrationBuilder.DropForeignKey(
                name: "FK_tasks_sprints_BoardId_SprintId",
                table: "tasks");

            migrationBuilder.DropIndex(
                name: "IX_tasks_BoardId_SprintId",
                table: "tasks");

            migrationBuilder.DropCheckConstraint(
                name: "CK_tasks_StoryPoints_Range",
                table: "tasks");

            migrationBuilder.DropUniqueConstraint(
                name: "AK_sprints_BoardId_Id",
                table: "sprints");

            migrationBuilder.DropIndex(
                name: "IX_sprints_BoardId_StartDate",
                table: "sprints");

            migrationBuilder.DropIndex(
                name: "IX_sprints_ProjectId_BoardId",
                table: "sprints");

            migrationBuilder.DropUniqueConstraint(
                name: "AK_boards_ProjectId_Id",
                table: "boards");

            migrationBuilder.DropColumn(
                name: "BoardId",
                table: "sprints");

            migrationBuilder.CreateIndex(
                name: "IX_boards_ProjectId",
                table: "boards",
                column: "ProjectId");

            migrationBuilder.AddForeignKey(
                name: "FK_tasks_sprints_SprintId",
                table: "tasks",
                column: "SprintId",
                principalTable: "sprints",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }
    }
}
