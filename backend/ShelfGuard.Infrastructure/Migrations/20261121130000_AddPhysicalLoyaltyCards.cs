using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261121130000_AddPhysicalLoyaltyCards")]
public sealed class AddPhysicalLoyaltyCards : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddUniqueConstraint("AK_customers_TenantId_Id", "customers", new[] { "TenantId", "Id" });
        migrationBuilder.CreateTable(
            name: "physical_loyalty_cards",
            columns: table => new
            {
                TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                CustomerId = table.Column<Guid>(type: "uuid", nullable: false),
                RevisionId = table.Column<Guid>(type: "uuid", nullable: false),
                Code = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_physical_loyalty_cards", x => new { x.TenantId, x.CustomerId });
                table.ForeignKey("FK_physical_loyalty_cards_customers_TenantId_CustomerId",
                    x => new { x.TenantId, x.CustomerId }, "customers", new[] { "TenantId", "Id" }, onDelete: ReferentialAction.Cascade);
            });
        migrationBuilder.CreateIndex("ux_physical_loyalty_cards_tenant_code", "physical_loyalty_cards",
            new[] { "TenantId", "Code" }, unique: true);
        migrationBuilder.Sql("""
            ALTER TABLE physical_loyalty_cards ENABLE ROW LEVEL SECURITY;
            ALTER TABLE physical_loyalty_cards FORCE ROW LEVEL SECURITY;
            CREATE POLICY tenant_isolation ON physical_loyalty_cards
                USING ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
                WITH CHECK ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("physical_loyalty_cards");
        migrationBuilder.DropUniqueConstraint("AK_customers_TenantId_Id", "customers");
    }
}
