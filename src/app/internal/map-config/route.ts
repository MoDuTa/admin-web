export const dynamic = "force-dynamic";

export function GET() {
  // Read the public SDK identifier at runtime, even in a prebuilt standalone image.
  const env = process.env;
  const clientId = env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID?.trim() || null;
  return Response.json({ clientId }, { headers: { "Cache-Control": "no-store" } });
}
