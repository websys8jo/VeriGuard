/**
 * JSON response the CDN may cache. P2 endpoints aggregate offline evaluation
 * data that only changes when the pipeline re-uploads it, so a successful
 * response is served from the edge for an hour and refreshed in the background
 * after that. Use only for successful GETs: errors must stay uncached.
 */
export function cachedJson(body: unknown): Response {
  return Response.json(body, {
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
