import {RECEIPT_RESPONSE_BYTES} from '../src/shared/receipt-limits';
import { DesktopError, serverAddress } from './security';
export type WireResponse = { status: number; body: unknown; cookie?: string };
export type WireRequest = { method: 'GET' | 'POST' | 'PUT'; path: string; body?: unknown; accessToken?: string; cookie?: string };
export type Transport = (server: string, request: WireRequest) => Promise<WireResponse>;

/** Main-process only. No cookie jar, redirects, renderer URLs, or arbitrary IPC request API. */
export const requestTimeout=(path:string)=>/^\/api\/erp\/receipts\/[0-9a-f-]{36}\/receive$/i.test(path)?125_000:15_000;
export function makeTransport(allowLocal: boolean): Transport {
  return async (server, request) => {
    const base = serverAddress(server, allowLocal);
    if (!/^\/api\/[a-z0-9/?=&%+._-]+$/i.test(request.path) || request.path.split('?', 1)[0].includes('..'))
      throw new DesktopError('request_path', 'Неприпустимий запит.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeout(request.path));
    try {
      const response = await fetch(base + request.path, {
        method: request.method, redirect: 'error', signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(request.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(request.accessToken ? { Authorization: `Bearer ${request.accessToken}` } : {}),
          ...(request.cookie ? { Cookie: request.cookie } : {}),
        },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      const receiptResponse=/^\/api\/receipts\/[0-9a-f-]{36}(?:\/items)?$/i.test(request.path);
      const responseLimit=receiptResponse?RECEIPT_RESPONSE_BYTES:4*1024*1024;
      const chunks: Uint8Array[] = []; let length = 0;
      if (response.body) {
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          length += chunk.byteLength;
          if (length > responseLimit) { controller.abort(); throw new DesktopError('response_size', 'Відповідь сервера завелика.'); }
          chunks.push(chunk);
        }
      }
      const content = Buffer.concat(chunks).toString('utf8');
      let body: unknown = null;
      if (content && response.headers.get('content-type')?.includes('json')) {
        try { body = JSON.parse(content); } catch { throw new DesktopError('response_format', 'Сервер повернув некоректні дані.'); }
      }
      const refresh = response.headers.getSetCookie().find(value => value.startsWith('refreshToken='));
      const cookie = refresh?.split(';', 1)[0];
      return { status: response.status, body, cookie };
    } catch (error) {
      if (error instanceof DesktopError) throw error;
      throw new DesktopError('network', 'Немає зв’язку з API-сервером. Перевірте адресу та мережу.');
    } finally { clearTimeout(timer); }
  };
}
