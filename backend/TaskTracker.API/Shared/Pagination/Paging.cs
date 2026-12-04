using TaskTracker.API.Shared.Exceptions;

namespace TaskTracker.API.Shared.Pagination
{
    public static class Paging
    {
        public const int DefaultPageSize = 20;
        public const int MaxPageSize = 100;

        public static void EnsureValid(int page, int pageSize)
        {
            if (page < 1)
                throw new BadUserInputException("Page must be 1 or more.");
            if (pageSize is < 1 or > MaxPageSize)
                throw new BadUserInputException($"Page size must be between 1 and {MaxPageSize}.");
        }

        public static long Skip(int page, int pageSize) => (long)(page - 1) * pageSize;

        public static int TotalPages(int totalCount, int pageSize) => (int)((totalCount + (long)pageSize - 1) / pageSize);
    }
}
