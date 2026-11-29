export function isMobileLoyaltyCode(code: string): boolean {
  return code.startsWith('SGCUS1.') || code.startsWith('SGLOY1.');
}

export function isPhysicalCardCode(code: string): boolean {
  return /^[A-Za-z0-9_-]{4,64}$/.test(code);
}

export function isExplicitBenefitCode(code: string): boolean {
  return /^SGBEN1\.[0-9]{4,12}$/.test(code);
}

export function isBareBenefitCode(code: string): boolean {
  return /^[0-9]{4,12}$/.test(code);
}

export async function routeScan<R>(
  code: string,
  handlers: {
    product: (code: string) => Promise<R | null>;
    mobile: (code: string) => Promise<R>;
    benefit?: (code: string) => Promise<R | null>;
    physical: (code: string) => Promise<R>;
    unknown: (code: string) => R;
  },
): Promise<R> {
  const value = code.trim();
  if (isMobileLoyaltyCode(value)) return handlers.mobile(value);
  if (isExplicitBenefitCode(value)) {
    return (await handlers.benefit?.(value)) ?? handlers.unknown(value);
  }
  const product = await handlers.product(value);
  if (product !== null) return product;
  if (isBareBenefitCode(value)) {
    const benefit = await handlers.benefit?.(value);
    if (benefit != null) return benefit;
  }
  return isPhysicalCardCode(value) ? handlers.physical(value) : handlers.unknown(value);
}
