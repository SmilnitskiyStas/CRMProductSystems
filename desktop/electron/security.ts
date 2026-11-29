export class DesktopError extends Error {
  constructor(public code: string, message: string, public status?: number) { super(message); }
}
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function serverAddress(raw: unknown, allowLocal: boolean): string {
  if (typeof raw !== 'string' || raw.length > 2048) throw new DesktopError('server_address', 'Укажіть адресу API-сервера.');
  try {
    const url = new URL(raw.trim());
    const local = allowLocal && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error();
    return url.origin;
  } catch { throw new DesktopError('server_address', 'Потрібна HTTPS-адреса сервера без шляху, пароля чи параметрів.'); }
}
export function text(value: unknown, max: number, name: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))
    throw new DesktopError('validation', `Перевірте поле «${name}».`);
  return value;
}
export function locationId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(value))
    throw new DesktopError('validation', 'Виберіть доступну локацію.');
  return value;
}
export function trustedFrame(senderId: number, expectedId: number, frameUrl: string, trustedUrl: string, mainFrame: boolean): boolean {
  return senderId === expectedId && mainFrame && frameUrl === trustedUrl;
}
export const productionCsp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
