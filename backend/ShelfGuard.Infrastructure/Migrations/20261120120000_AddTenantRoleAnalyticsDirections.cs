using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261120120000_AddTenantRoleAnalyticsDirections")]
public sealed class AddTenantRoleAnalyticsDirections : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.AddColumn<List<string>>(
            name: "AnalyticsDirections", table: "tenant_roles", type: "text[]", nullable: true);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.DropColumn(name: "AnalyticsDirections", table: "tenant_roles");
}
