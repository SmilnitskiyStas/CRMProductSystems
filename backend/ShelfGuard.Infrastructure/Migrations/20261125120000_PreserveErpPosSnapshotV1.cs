using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261125120000_PreserveErpPosSnapshotV1")]
public sealed class PreserveErpPosSnapshotV1 : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql(SnapshotSql(
            "- ARRAY['LoyaltyIdentification','BenefitCodeId','BenefitCode','BenefitName','BenefitProofHash','BenefitDiscountAmount']"));

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql(SnapshotSql(string.Empty));

    // Existing postings persist this v1 projection and use exact equality to validate returns.
    private static string SnapshotSql(string excludedReleaseFields) => $$"""
        CREATE OR REPLACE FUNCTION public.erp_w4_pos_snapshot(sale_id uuid) RETURNS jsonb LANGUAGE sql STABLE
          SET search_path=pg_catalog,public AS $$
          SELECT jsonb_build_object(
            'header', to_jsonb(t)-ARRAY['FiscalNumber','Status','RetryCount','PricingArchiveRequired']
              {{excludedReleaseFields}},
            'items', coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i."Id") FROM public.pos_transaction_items i WHERE i."TransactionId"=t."Id"), '[]'::jsonb))
          FROM public.pos_transactions t WHERE t."Id"=sale_id
        $$;
        """;
}
