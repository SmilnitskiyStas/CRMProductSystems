using System.Globalization;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Infrastructure.Authorization;
using ShelfGuard.Infrastructure.Data.Repositories;

namespace ShelfGuard.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/marketing-analytics/bonus-movement")]
[RequireAnalyticsReport(AnalyticsReport.BonusMovement)]
public sealed class BonusMovementController(TenantAnalyticsAccess access, BonusMovementReport report) : ControllerBase
{
    private static readonly TimeZoneInfo ReportZone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Kyiv");

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] Guid[]? storeIds, [FromQuery] string? entryType, [FromQuery] int page = 1,
        CancellationToken ct = default)
    {
        var (filter, error) = BuildFilter(from, to, storeIds, entryType);
        if (filter is null) return BadRequest(new { error });

        var scope = (await access.GetScopeAsync(ct))!;
        return Ok(await report.ReadAsync(scope, filter, page, ct));
    }

    [HttpGet("export")]
    public async Task<IActionResult> Export([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] Guid[]? storeIds, [FromQuery] string? entryType, CancellationToken ct)
    {
        var (filter, error) = BuildFilter(from, to, storeIds, entryType);
        if (filter is null) return BadRequest(new { error });

        var scope = (await access.GetScopeAsync(ct))!;
        var rows = await report.ExportAsync(scope, filter, ct);
        if (rows.Count > BonusMovementReport.ExportLimit)
            return BadRequest(new { error = "The export exceeds 50,000 operations. Select a shorter period." });

        var csv = new StringBuilder("timestamp_utc,operation,amount,receipt,store\r\n");
        foreach (var row in rows)
        {
            csv.Append(row.OccurredAt.UtcDateTime.ToString("O", CultureInfo.InvariantCulture)).Append(',')
                .Append(CsvText(row.EntryType)).Append(',')
                .Append(row.Amount.ToString(CultureInfo.InvariantCulture)).Append(',')
                .Append(CsvText(row.ReceiptNumber)).Append(',')
                .Append(CsvText(row.StoreName)).Append("\r\n");
        }

        var bytes = Encoding.UTF8.GetBytes("\uFEFF" + csv);
        return File(bytes, "text/csv; charset=utf-8", $"bonus-movement-{from:yyyy-MM-dd}-{to:yyyy-MM-dd}.csv");
    }

    private static (BonusMovementFilter? Filter, string? Error) BuildFilter(
        DateOnly? from, DateOnly? to, Guid[]? storeIds, string? entryType)
    {
        if (from is not { } start || to is not { } end || start == DateOnly.MinValue ||
            end == DateOnly.MaxValue || end < start || end.DayNumber - start.DayNumber >= 366)
            return (null, "Select a valid period of up to 366 days.");
        if (entryType is not null && !LoyaltyEntryType.All.Contains(entryType))
            return (null, "Unknown bonus operation type.");

        return (new BonusMovementFilter(UtcMidnight(start), UtcMidnight(end.AddDays(1)), storeIds ?? [], entryType), null);
    }

    private static DateTimeOffset UtcMidnight(DateOnly date) =>
        TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(TimeOnly.MinValue), ReportZone);

    private static string CsvText(string? value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var startsWithFormula = value.TrimStart().FirstOrDefault() is '=' or '+' or '-' or '@';
        var safe = startsWithFormula || value[0] is '\t' or '\r' or '\n' ? "'" + value : value;
        return $"\"{safe.Replace("\"", "\"\"")}\"";
    }
}
