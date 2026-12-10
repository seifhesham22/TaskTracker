using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TaskTracker.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddTaskHistoryRetention : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_task_history_CreatedAt",
                table: "task_history",
                column: "CreatedAt");

            migrationBuilder.Sql("""
                CREATE OR REPLACE FUNCTION refuse_task_history_change() RETURNS trigger AS $$
                BEGIN
                    IF pg_trigger_depth() = 1
                        AND NOT (TG_OP = 'DELETE'
                            AND TG_TABLE_NAME = 'task_history'
                            AND OLD."CreatedAt" < now() - interval '90 days') THEN
                        RAISE EXCEPTION 'Task history can''t be changed or deleted.';
                    END IF;

                    IF TG_OP = 'DELETE' THEN
                        RETURN OLD;
                    END IF;

                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                CREATE OR REPLACE FUNCTION refuse_task_history_change() RETURNS trigger AS $$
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
                """);

            migrationBuilder.DropIndex(
                name: "IX_task_history_CreatedAt",
                table: "task_history");
        }
    }
}
