import { NextResponse } from 'next/server';
import { getStore } from '@/lib/booking/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const store = getStore();
  if (!store) return NextResponse.json({ available: false, types: [] }, { status: 503 });
  try {
    const [types, settings] = await Promise.all([store.listEventTypes(true), store.getSettings()]);
    return NextResponse.json({
      available: true,
      owner: settings.display_name,
      types: types.map((t) => ({ slug: t.slug, title: t.title, description: t.description, duration_min: t.duration_min, location_kind: t.location_kind, question: t.question })),
    });
  } catch (e) {
    console.error('[booking] types failed', e);
    return NextResponse.json({ available: false, types: [] }, { status: 503 });
  }
}
