using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261121140000_AddPosBenefitCodes")]
public sealed class AddPosBenefitCodes : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "pos_benefit_codes",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                Code = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                Name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                Enabled = table.Column<bool>(type: "boolean", nullable: false),
                StartsAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                EndsAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                StoreIds = table.Column<Guid[]>(type: "uuid[]", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_pos_benefit_codes", x => x.Id);
                table.ForeignKey("FK_pos_benefit_codes_tenants_TenantId", x => x.TenantId,
                    "tenants", "Id", onDelete: ReferentialAction.Cascade);
            });
        migrationBuilder.CreateIndex("ux_pos_benefit_codes_tenant_code", "pos_benefit_codes",
            new[] { "TenantId", "Code" }, unique: true);
        migrationBuilder.Sql("""
            ALTER TABLE pos_benefit_codes ENABLE ROW LEVEL SECURITY;
            ALTER TABLE pos_benefit_codes FORCE ROW LEVEL SECURITY;
            CREATE POLICY tenant_isolation ON pos_benefit_codes
                USING ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
                WITH CHECK ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
            DO $$
            DECLARE
                tenant_table_owner text;
            BEGIN
                SELECT pg_get_userbyid(relowner) INTO tenant_table_owner FROM pg_class WHERE oid = 'tenants'::regclass;
                EXECUTE format('GRANT SELECT, INSERT, UPDATE ON pos_benefit_codes TO %I', tenant_table_owner);
                IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'shelfguard_app') THEN
                    GRANT SELECT, INSERT, UPDATE ON pos_benefit_codes TO shelfguard_app;
                END IF;
            END $$;
            """);
        migrationBuilder.AddColumn<Guid>("BenefitCodeId", "pos_transactions", type: "uuid", nullable: true);
        migrationBuilder.AddColumn<string>("BenefitCode", "pos_transactions", maxLength: 12, nullable: true);
        migrationBuilder.AddColumn<string>("BenefitName", "pos_transactions", maxLength: 120, nullable: true);
        migrationBuilder.AddColumn<string>("BenefitProofHash", "pos_transactions", maxLength: 64, nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("pos_benefit_codes");
        migrationBuilder.DropColumn("BenefitCodeId", "pos_transactions");
        migrationBuilder.DropColumn("BenefitCode", "pos_transactions");
        migrationBuilder.DropColumn("BenefitName", "pos_transactions");
        migrationBuilder.DropColumn("BenefitProofHash", "pos_transactions");
    }
}
