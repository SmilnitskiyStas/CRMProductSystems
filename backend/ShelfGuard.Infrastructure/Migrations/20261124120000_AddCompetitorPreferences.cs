using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261124120000_AddCompetitorPreferences")]
public sealed class AddCompetitorPreferences : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // AddErpParallelSchema owns the existing (TenantId, Id) key on locations.
        migrationBuilder.CreateTable(
            name: "competitor_preferences",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false, defaultValueSql: "gen_random_uuid()"),
                TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                LocationId = table.Column<Guid>(type: "uuid", nullable: true),
                City = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                RetailerIds = table.Column<string[]>(type: "text[]", nullable: false),
                UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "NOW()"),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_competitor_preferences", row => row.Id);
                table.ForeignKey("FK_competitor_preferences_tenants_TenantId",
                    row => row.TenantId, "tenants", "Id", onDelete: ReferentialAction.Cascade);
                table.ForeignKey("FK_competitor_preferences_locations_TenantId_LocationId",
                    row => new { row.TenantId, row.LocationId }, "locations", new[] { "TenantId", "Id" },
                    onDelete: ReferentialAction.Cascade);
            });
        migrationBuilder.CreateIndex("uq_competitor_preferences_scope", "competitor_preferences",
                new[] { "TenantId", "LocationId" }, unique: true)
            .Annotation("Npgsql:NullsDistinct", false);

        migrationBuilder.Sql("""
            ALTER TABLE competitor_preferences ENABLE ROW LEVEL SECURITY;
            ALTER TABLE competitor_preferences FORCE ROW LEVEL SECURITY;
            CREATE POLICY tenant_isolation ON competitor_preferences
                USING ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
                WITH CHECK ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
            CREATE POLICY provider_bypass ON competitor_preferences
                USING (current_setting('app.role', true) IN ('provider', 'provider_admin'));
            CREATE POLICY worker_bypass ON competitor_preferences
                USING (current_setting('app.role', true) = 'worker');
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("competitor_preferences");
    }
}
