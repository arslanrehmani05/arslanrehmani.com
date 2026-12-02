# arslanrehmani.com — Project Instructions

Last updated: 17 November 2026. Read `CONTEXT.md` first for positioning.

## What this is

Arslan Rehmani's personal brand site and main commercial asset. It is a conversion tool, not a brochure. A serious buyer who lands here should conclude within 10 seconds that this person understands their problem and is worth contacting.

## Stack

- Next.js 14 App Router with TypeScript
- Tailwind CSS
- Sanity v3 for articles (`/thinking`)
- Supabase for lead capture and tool outputs
- Vercel deployment from `main`
- Claude API for the tools that need it, server-side only

## Commands

- `npm run dev`
- `npm run build`
- `npm run lint`
- `npx tsc --noEmit` (run after a build; stale files in `.next/types` cause false errors after a route is deleted)

## Site structure

```
app/
  page.tsx              Homepage: hero, problems, case studies, products, how I work, about, CTA
  work/page.tsx         Case studies index
  work/[slug]/page.tsx  One case study
  products/page.tsx     The products
  services/page.tsx     Three ways to work together
  about/page.tsx
  contact/page.tsx      + contact-form.tsx (client component)
  tools/page.tsx        Tools index, built from lib/tools/registry.ts
  tools/<slug>/page.tsx Eleven tools. See TOOLS-SYSTEM.md, the full tools specification
  thinking/             Articles from Sanity (not in the main navigation)
  api/leads, api/audit, api/calculator, api/scan
lib/
  content.ts            Every client figure and product description. Single source of truth.
  tools/registry.ts     The list of tools
  tools/calc.ts         Every tool calculation, as pure functions
  supabase.ts, emails.ts, types.ts, calculators/, pdf/
components/
  navigation, footer, hero, problem-section, featured-work, products-grid,
  how-i-work, about-section, final-cta, operational-scan, pipeline-mini-demo,
  tools/ui, tools/tool-shell, tools/<slug>
```

Navigation: Work, Products, Services, Tools, About, plus a "Start a conversation" button.

Removed routes redirect in `next.config.mjs`: `/projects`, `/agents`, `/industries`, `/enterprise`, `/security`, `/proof-ledger`, `/lab`, `/diagnostics`, `/tools/audit`, `/tools/decision`, `/tools/cost-estimator`, `/tools/access-audit`.

## The one rule about numbers

Every client figure and product description lives in `lib/content.ts`. Pages import from it. Never type a client number into a page or component, because that is how two pages end up disagreeing.

Nothing goes into `lib/content.ts` unless it can be shown on a call or opened at a URL. If a figure, a client result, a certification or a guarantee cannot be backed that way, it does not go on the site. No placeholder numbers, ever.

## Content rules

- TextileMode is always the first case study. Never reorder.
- Belhide is a client, never Arslan's own business. Never "my brand" or "building in public".
- Lead with the business problem and the outcome. Do not lead with technology.
- No tool, framework or model names in headlines or hero copy. The channels a client sells through (for example Shopify, Amazon) may be named in body copy.
- No mention of Vanthrope, ACCA, courses, certificates, age or location. See `CONTEXT.md`.
- First person singular. Never "we".
- Every external link must resolve. Check before adding one.
- One call to action across the site: "Start a conversation", leading to `/contact`. The navigation and page CTAs stay that. Booking (Dec 2026) is a secondary path: a "Book a call" link on `/contact` and the `/book` pages only, never in the navigation, hero or case studies. Do not promise a call length in copy; the length is set per meeting type in the admin.

## Copy standards

- **Never use:** "passionate", "innovative", "cutting-edge", "journey", "lifelong learner", "enterprise-grade", "guarantee", "zero" as a boast, "swarm", or any years-of-experience claim.
- **Never use** exclamation marks.
- **Always use:** specific numbers, specific outcomes, checkable facts, plain words.
- **Every case study:** the situation, what was going wrong, what was built, the results.
- If a sentence would make a careful buyer roll their eyes, cut it.

## Design system

The site is monochrome. The colour tokens in `app/globals.css` are the source of truth.

- Background `--bg-primary: #111113`; cards use `--bg-secondary` (5% white)
- Text `--text-primary: #f0f0f2`, `--text-muted` (55% white), `--text-subtle` (35% white)
- Borders `--border` (8% white); hover border `--border-gold` (16% white)
- The `accent-gold` token names are legacy. They now resolve to white. Do not reintroduce gold.
- Font: Inter, loaded with `next/font` in `app/layout.tsx`
- Headlines use the `.headline` class (medium weight, tight tracking)
- Section labels use the `.eyebrow` class
- Buttons use `.btn-primary` and `.btn-ghost`
- Cards: `rounded-2xl bg-bg-secondary border border-border-color`, padding `p-6 md:p-8`
- Sections: `py-20 md:py-28`, container `max-w-6xl mx-auto px-6`, a top border between sections
- No stock photography. No decorative gradients beyond the page background.
- No animation beyond hover transitions on new work. Some older tool components still use framer-motion.

## Architecture rules

- All Claude API calls are server-side, in API routes.
- No API keys in client components.
- Lead and tool submissions go through API routes to Supabase.
- `insertLead` does not ask for the inserted row back, because the anon role may insert but not read.
- Booking: `/book` (meeting types), `/book/[slug]` (pick a time, shown in the visitor's own time zone), `/book/manage/[token]` (confirmation, reschedule, cancel; noindex, token is the only key). API: `/api/booking` (create or move), `/api/booking/slots`, `/api/booking/types`, `/api/booking/manage`, `/api/calendar/[token]` (private iCalendar feed that the iPhone subscribes to). Logic is in `lib/booking/` (`engine.ts` slots and time zones, `ics.ts`, `busy.ts` outside calendars, `service.ts`, `mail.ts` Resend, two stores). `npm test` covers the pure logic. The owner's time zone is never sent to the browser (no location on the site).
- Video share links (Dec 2026): `/v/[token]` plays a video the owner uploaded from the ops app (Work, Recorder, Get link). The page is server rendered with the service-role key, makes a 4-hour signed link to the file in the private `videos` bucket, and is `noindex` and in `robots.txt`. `Player` reports a play (counts one view per browser session) and the furthest point reached to `POST /api/video/[token]/event`, which calls the `record_video_event` SQL function (service role only). The first play emails the owner. `?preview=1` reports nothing. Tables, bucket and policies are in the ops repo: `supabase/videos.sql`. Never add an anon policy for these. `VIDEO_STORE=memory` is for local tests only.
- Booking stores: Supabase when `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set; `BOOKING_STORE=memory` is for local development and tests only (resets on restart). With neither, `/book` says booking is not open and the API returns 503.
- `/api/leads` returns a real failure when a lead cannot be saved, and the contact form shows an error with an email fallback. Never report success on failure.

## Supabase tables

- `leads`: `id`, `email`, `source`, `created_at`, and optionally `source_tool`, `tool_data jsonb`
- `tool_submissions`: `id`, `tool`, `inputs jsonb`, `report text`, `email`, `created_at`
- RLS: insert only for the anon role, no select. Service role key is server-side only.
- Never hard delete. Soft delete with a `deleted_at` column.
- Booking (`supabase/booking.sql`): `booking_settings`, `event_types`, `availability_rules`, `day_overrides`, `bookings`, `calendar_events`. RLS is on with **no anon policies**: guests never touch these tables. Only the signed-in owner (`is_booking_owner()`) can read or write them, from the admin in the ops app. The public site reaches them only through `/api/booking/*` using the service-role key. A database exclusion constraint makes a double booking impossible.

## Performance and accessibility

- All images through `next/image` with sizes set.
- Static generation for content pages.
- Minimum 44px tap targets.
- All grids collapse to one column on mobile.
- Every form field has a visible label.

## Environment variables

```env
NEXT_PUBLIC_SANITY_PROJECT_ID=
NEXT_PUBLIC_SANITY_DATASET=production
SANITY_API_TOKEN=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
ANTHROPIC_API_KEY=
# Booking
RESEND_API_KEY=
BOOKING_FROM_EMAIL=        # a sender on a domain verified in Resend, e.g. "Arslan Rehmani <bookings@arslanrehmani.com>"
BOOKING_OWNER_EMAIL=       # fallback for the new-booking alert; the admin setting wins
NEXT_PUBLIC_SITE_URL=https://arslanrehmani.com
BOOKING_STORE=             # memory = local development only
```

## Don't

- Don't add a page, a stat or a claim to fill space.
- Don't add popups, exit-intent modals or live chat.
- Don't put API keys in client components.
- Don't use inline styles. Tailwind classes only.
