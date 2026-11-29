using System.Text.Json;
using ShelfGuard.Application.Features.Locations.Dtos;

namespace ShelfGuard.Application.Features.Locations;

public static class ZoneEquipmentPlanner
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static (string? Position, int Sections, string? Error) Build(ZoneEquipmentRequest e)
    {
        if (e.WidthCm is < 10 or > 2000 || e.DepthCm is < 10 or > 2000
            || e.WallCm < 0 || e.DividerCm < 0 || e.WallCm > 100 || e.DividerCm > 100
            || e.BasketWidthCm is <= 0 or > 2000 || e.BasketDepthCm is <= 0 or > 2000)
            return (null, 0, "Equipment dimensions must be 10–2000 cm; wall and divider thickness must be 0–100 cm.");
        if (e.Rows is < 1 or > 20 || e.Columns is < 1 or > 20
            || e.CompartmentRows is < 1 or > 10 || e.CompartmentColumns is < 1 or > 10
            || (long)e.Rows * e.Columns * e.CompartmentRows * e.CompartmentColumns > 200)
            return (null, 0, "Choose 1–200 sections in total.");

        var innerW = e.WidthCm - 2 * e.WallCm;
        var innerD = e.DepthCm - 2 * e.WallCm;
        var basketW = e.BasketWidthCm ?? (innerW - (e.Columns - 1) * e.DividerCm) / e.Columns;
        var basketD = e.BasketDepthCm ?? (innerD - (e.Rows - 1) * e.DividerCm) / e.Rows;
        var usedW = e.Columns * basketW + (e.Columns - 1) * e.DividerCm;
        var usedD = e.Rows * basketD + (e.Rows - 1) * e.DividerCm;
        var sectionW = (basketW - (e.CompartmentColumns - 1) * e.DividerCm) / e.CompartmentColumns;
        var sectionD = (basketD - (e.CompartmentRows - 1) * e.DividerCm) / e.CompartmentRows;
        if (innerW <= 0 || innerD <= 0 || sectionW < 1 || sectionD < 1
            || usedW - innerW > 0.000001m || usedD - innerD > 0.000001m)
            return (null, 0, "Baskets and partitions do not fit inside the equipment. Check dimensions, walls and gaps.");

        var scale = Math.Min(8m, Math.Min(800m / e.WidthCm, 600m / e.DepthCm));
        var originX = e.WallCm + (innerW - usedW) / 2;
        var originY = e.WallCm + (innerD - usedD) / 2;
        var items = new List<object>();
        for (var row = 0; row < e.Rows; row++)
        for (var column = 0; column < e.Columns; column++)
        for (var partRow = 0; partRow < e.CompartmentRows; partRow++)
        for (var partColumn = 0; partColumn < e.CompartmentColumns; partColumn++)
        {
            var basketNumber = row * e.Columns + column + 1;
            var compartmentNumber = partRow * e.CompartmentColumns + partColumn + 1;
            items.Add(new {
                shelfId = Guid.NewGuid(), label = $"{basketNumber}.{compartmentNumber}", placed = true,
                x = 40 + (originX + column * (basketW + e.DividerCm) + partColumn * (sectionW + e.DividerCm)) * scale,
                y = 40 + (originY + row * (basketD + e.DividerCm) + partRow * (sectionD + e.DividerCm)) * scale,
                w = sectionW * scale, h = sectionD * scale,
                equipmentCell = new { basketNumber, compartmentNumber, widthCm = sectionW, depthCm = sectionD },
            });
        }
        var position = JsonSerializer.Serialize(new {
            version = 1, grid = 1,
            canvasW = Math.Max(400, Math.Ceiling(e.WidthCm * scale + 80)),
            canvasH = Math.Max(300, Math.Ceiling(e.DepthCm * scale + 80)),
            equipment = new { e.WidthCm, e.DepthCm, e.WallCm, e.Rows, e.Columns, e.DividerCm,
                e.CompartmentRows, e.CompartmentColumns, BasketWidthCm = basketW, BasketDepthCm = basketD, pixelsPerCm = scale },
            items,
        }, JsonOptions);
        return (position, items.Count, null);
    }
}
