using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261121150000_AddPosBenefitPricing")]
public sealed class AddPosBenefitPricing : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<decimal>("DiscountPercent", "pos_benefit_codes", type: "numeric(5,2)",
            precision: 5, scale: 2, nullable: false, defaultValue: 0m);
        migrationBuilder.AddColumn<bool>("StackWithLoyaltyDiscount", "pos_benefit_codes", nullable: false, defaultValue: false);
        migrationBuilder.AddColumn<bool>("AllowBonusRedemption", "pos_benefit_codes", nullable: false, defaultValue: true);
        migrationBuilder.AddColumn<bool>("AllowBonusAccrual", "pos_benefit_codes", nullable: false, defaultValue: true);
        migrationBuilder.AddCheckConstraint("ck_pos_benefit_codes_discount_percent", "pos_benefit_codes",
            "\"DiscountPercent\" BETWEEN 0 AND 100");
        migrationBuilder.AddColumn<decimal>("BenefitDiscountAmount", "pos_transactions", type: "numeric(12,2)",
            precision: 12, scale: 2, nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint("ck_pos_benefit_codes_discount_percent", "pos_benefit_codes");
        migrationBuilder.DropColumn("DiscountPercent", "pos_benefit_codes");
        migrationBuilder.DropColumn("StackWithLoyaltyDiscount", "pos_benefit_codes");
        migrationBuilder.DropColumn("AllowBonusRedemption", "pos_benefit_codes");
        migrationBuilder.DropColumn("AllowBonusAccrual", "pos_benefit_codes");
        migrationBuilder.DropColumn("BenefitDiscountAmount", "pos_transactions");
    }
}
