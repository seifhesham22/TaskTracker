namespace TaskTracker.API.Domain.Enums
{
    public static class ColumnCategoryExtensions
    {
        public static bool IsActive(this ColumnCategory category) =>
            category is ColumnCategory.InProgress or ColumnCategory.Done;

        public static bool IsOpen(this ColumnCategory category) =>
            category is ColumnCategory.Backlog or ColumnCategory.ToDo or ColumnCategory.InProgress;
    }
}
