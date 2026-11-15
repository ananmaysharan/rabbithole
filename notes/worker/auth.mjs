import { createHmac, timingSafeEqual } from 'node:crypto';

export function equalSecret(a, b) {
  const hash = value => createHmac('sha256', 'loose-ends-compare').update(value ?? '').digest();
  return !!a && !!b && timingSafeEqual(hash(a), hash(b));
}
export function sessionToken(secret) {
  const expires = String(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return `${expires}.${createHmac('sha256', secret).update(expires).digest('base64url')}`;
}
export function validSession(cookie, secret) {
  const value = /(?:^|;\s*)loose_session=([^;]+)/.exec(cookie ?? '')?.[1];
  if (!value) return false;
  const [expires, signature] = value.split('.');
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now()) return false;
  return equalSecret(signature, createHmac('sha256', secret).update(expires).digest('base64url'));
}
