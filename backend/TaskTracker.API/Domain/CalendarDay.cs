namespace TaskTracker.API.Domain
{
    public static class CalendarDay
    {
        public static DateTime Of(DateTimeOffset date) => DateTime.SpecifyKind(date.Date, DateTimeKind.Utc);
    }
}
