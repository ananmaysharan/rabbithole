export type Thought = { id: string; text: string; createdAt: string; source: 'web' | 'shortcut' };
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try { response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); }
  catch { throw new ApiError('You’re offline. Try again when you’re connected.', 0); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(body.error ?? 'Something went wrong. Try again.', response.status);
  return body;
}
