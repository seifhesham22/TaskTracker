using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddTaskHistory : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "task_history",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    TaskId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_task_history", x => x.Id);
                    table.ForeignKey(
                        name: "FK_task_history_AspNetUsers_ActorId",
                        column: x => x.ActorId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_task_history_tasks_TaskId",
                        column: x => x.TaskId,
                        principalTable: "tasks",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "task_field_changes",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    EntryId = table.Column<Guid>(type: "uuid", nullable: false),
                    Field = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    OldValue = table.Column<string>(type: "text", nullable: true),
                    NewValue = table.Column<string>(type: "text", nullable: true),
                    AssigneeId = table.Column<Guid>(type: "uuid", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_task_field_changes", x => x.Id);
                    table.ForeignKey(
                        name: "FK_task_field_changes_AspNetUsers_AssigneeId",
                        column: x => x.AssigneeId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_task_field_changes_task_history_EntryId",
                        column: x => x.EntryId,
                        principalTable: "task_history",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_task_field_changes_AssigneeId",
                table: "task_field_changes",
                column: "AssigneeId");

            migrationBuilder.CreateIndex(
                name: "IX_task_field_changes_EntryId_Field",
                table: "task_field_changes",
                columns: new[] { "EntryId", "Field" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_task_history_ActorId",
                table: "task_history",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_task_history_TaskId_CreatedAt_Id",
                table: "task_history",
                columns: new[] { "TaskId", "CreatedAt", "Id" });

            migrationBuilder.Sql("""
                CREATE FUNCTION refuse_task_history_change() RETURNS trigger AS $$
                BEGIN
                    IF pg_trigger_depth() = 1 THEN
                        RAISE EXCEPTION 'Task history can''t be changed or deleted.';
                    END IF;

                    IF TG_OP = 'DELETE' THEN
                        RETURN OLD;
                    END IF;

                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;

                CREATE TRIGGER task_history_refuse_change
                BEFORE UPDATE OR DELETE ON task_history
                FOR EACH ROW EXECUTE FUNCTION refuse_task_history_change();

                CREATE TRIGGER task_field_changes_refuse_change
                BEFORE UPDATE OR DELETE ON task_field_changes
                FOR EACH ROW EXECUTE FUNCTION refuse_task_history_change();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP TRIGGER IF EXISTS task_field_changes_refuse_change ON task_field_changes;
                DROP TRIGGER IF EXISTS task_history_refuse_change ON task_history;
                DROP FUNCTION IF EXISTS refuse_task_history_change();
                """);

            migrationBuilder.DropTable(
                name: "task_field_changes");

            migrationBuilder.DropTable(
                name: "task_history");
        }
    }
}
