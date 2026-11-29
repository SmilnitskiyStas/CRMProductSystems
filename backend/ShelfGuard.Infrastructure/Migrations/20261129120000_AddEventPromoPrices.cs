using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261129120000_AddEventPromoPrices")]
public sealed class AddEventPromoPrices : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<decimal>("PromoPrice", "demand_event_coefficients", "numeric(18,2)", nullable: true);
        migrationBuilder.AddColumn<Guid>("DemandEventId", "promotion_rules", "uuid", nullable: true);
        migrationBuilder.CreateIndex("IX_promotion_rules_TenantId_DemandEventId", "promotion_rules",
            new[] { "TenantId", "DemandEventId" }, filter: "\"DemandEventId\" IS NOT NULL");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex("IX_promotion_rules_TenantId_DemandEventId", "promotion_rules");
        // Existing sales retain their references to immutable rules and versions.
        migrationBuilder.Sql("""
            ALTER TABLE promotion_rules NO FORCE ROW LEVEL SECURITY;
            UPDATE promotion_rules SET "Status" = 'archived' WHERE "DemandEventId" IS NOT NULL;
            ALTER TABLE promotion_rules FORCE ROW LEVEL SECURITY;
            """);
        migrationBuilder.DropColumn("DemandEventId", "promotion_rules");
        migrationBuilder.DropColumn("PromoPrice", "demand_event_coefficients");
    }
}
