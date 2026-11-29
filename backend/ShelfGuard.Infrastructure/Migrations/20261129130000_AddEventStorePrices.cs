using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261129130000_AddEventStorePrices")]
public sealed class AddEventStorePrices : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.AddColumn<string>("StorePricesJson", "demand_event_coefficients", "jsonb", nullable: true);

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Previous application versions cannot maintain published rules sourced from store groups.
        migrationBuilder.Sql("""
            ALTER TABLE promotion_rules NO FORCE ROW LEVEL SECURITY;
            UPDATE promotion_rules SET "Status" = 'archived'
            WHERE "Status" = 'published' AND "DemandEventId" IN (
                SELECT "EventId" FROM demand_event_coefficients WHERE "StorePricesJson" IS NOT NULL
            );
            ALTER TABLE promotion_rules FORCE ROW LEVEL SECURITY;
            """);
        migrationBuilder.DropColumn("StorePricesJson", "demand_event_coefficients");
    }
}
