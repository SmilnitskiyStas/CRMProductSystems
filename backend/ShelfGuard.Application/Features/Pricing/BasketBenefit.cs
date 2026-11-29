using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Application.Features.Promotions;

namespace ShelfGuard.Application.Features.Pricing;

/// <summary>Signed pricing terms only. Archived baskets do not need the benefit code or proof.</summary>
public sealed record BasketBenefit(decimal DiscountPercent, bool StackWithLoyaltyDiscount,
    bool AllowBonusRedemption, bool AllowBonusAccrual)
{
    public static BasketBenefit? From(PosBenefitIdentity? benefit) => benefit is null ? null : new(
        benefit.DiscountPercent, benefit.StackWithLoyaltyDiscount, benefit.AllowBonusRedemption, benefit.AllowBonusAccrual);

    public PromotionSegment Apply(PromotionSegment existing, decimal retail, decimal stockDiscount, decimal tierPercent,
        out decimal benefitAmount)
    {
        benefitAmount = 0;
        if (DiscountPercent == 0) return existing;
        // The tier's existing rounding and retail basis are shared with the normal stock+tier price.
        var tierDiscount = StackWithLoyaltyDiscount ? decimal.Round(retail * tierPercent / 100m, 2, MidpointRounding.ToEven) : 0;
        var basis = Math.Max(0, retail - stockDiscount - tierDiscount);
        var unitDiscount = Math.Min(basis, CompatibilityBasket.Money(basis * DiscountPercent / 100m));
        var price = basis - unitDiscount;
        if (unitDiscount <= 0 || price >= existing.UnitPrice) return existing;

        benefitAmount = CompatibilityBasket.Money(basis * existing.Quantity) - CompatibilityBasket.Money(price * existing.Quantity);
        return new(existing.Quantity, price);
    }
}
