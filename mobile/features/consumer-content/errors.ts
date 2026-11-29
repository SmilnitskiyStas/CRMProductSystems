export function consumerContentErrorMessage(error: unknown, fallback: string): string {
  const response = (error as { response?: { status?: number; data?: { error?: string } } } | null)?.response;
  if (response?.status === 403 && response.data?.error === 'Feature not enabled') {
    return 'Магазин ще не активував цей розділ. Зверніться до магазину або перевірте пізніше.';
  }
  if (response?.status === 401) return 'Сесію завершено. Увійдіть у застосунок ще раз.';
  return fallback;
}
