export type CompetitorPriceStatus = "available" | "outOfStock" | "unavailable";

export type CompetitorPricePromotion = {
  price: number;
  regularPrice: number | null;
  startsAt: string | null;
  endsAt: string | null;
  state: "active" | "upcoming";
  title: string | null;
  url: string | null;
};

export type CompetitorPriceOffer = {
  retailer: string;
  price: number | null;
  currency: string;
  url: string | null;
  status: CompetitorPriceStatus;
  checkedAt: string | null;
  promotions?: CompetitorPricePromotion[] | null;
};

export type CompetitorPriceComparison = {
  itemId: string;
  itemName: string;
  barcodes: string[];
  ownPrice: number | null;
  currency: "UAH";
  offers: CompetitorPriceOffer[];
};

export type CompetitorPreferenceSelection = {
  locationId: string | null;
  city: string | null;
  retailerIds: string[];
};

export type CompetitorPreferences = CompetitorPreferenceSelection & {
  retailers: { id: string; name: string }[];
  hasPreferences: boolean;
  inherited: boolean;
  canEdit: boolean;
};
