export function json(data, { status = 200, cache = status >= 400 ? 'no-store' : 'public, max-age=600' } = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': cache } });
}
