const identificationLabels = {
  1: "mobileQr",
  2: "cardNumber",
  3: "phone",
  4: "accountNumber",
  5: "physicalCard",
} as const;

export function loyaltyIdentificationLabel(identification: number | null, linked: boolean) {
  const label = identificationLabels[identification as keyof typeof identificationLabels];
  return label ?? (linked ? "unknown" : "unlinked");
}
