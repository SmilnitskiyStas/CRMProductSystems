namespace ShelfGuard.Domain.Constants;

public static class AnalyticsDirections
{
    public const string Inventory = "inventory";
    public const string Sales = "sales";
    public const string Production = "production";
    public const string MobileApp = "mobile_app";
    public const string Marketing = "marketing";

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        Inventory, Sales, Production, MobileApp, Marketing,
    };
}
