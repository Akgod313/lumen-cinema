# Lumen Cinema

A full-stack TypeScript ticketing app for cinemas and other seated events. Try an auditorium in 3D, preview the screen from any available seat, book a group, then inspect the booking through the admin account.

## Lumen Business

Sign in at `/business` and choose **Create company**. The creator owns that workspace. Add a hall under **Cinema halls**, create and schedule an event under **Events**, review prices, then choose **Open bookings**. The link `/?company=<id>` lists that company's programme. Anyone with the link can browse and signed-in customers can reserve seats. **Pause bookings** closes the page to new reservations. Existing tickets remain accessible in **My tickets** across companies.

- Owners control publication and team access. Managers can run halls, pricing and seat bookings. Analysts see aggregate reports. Independent businesses identify orders by booking ID and seat. Customer names and contact details stay hidden from these workspaces.
- Under **Team**, choose a role and create an invitation code. Share it privately with the intended recipient. The label is a reminder, not an identity check. The first eligible signed-in account to enter the code under **Join a team** receives access. Codes expire after 48 hours. An owner can revoke a pending code or remove an active member.
- The workspace switcher is available after sign-in. Existing admins own the original Lumen cinema only. Its public page stays open at `/`. The legacy `/admin` route remains available for those admins.
- New companies start with a blank programme. Times use IST and prices use INR. Company names are self-declared. No real payments or automatic invitation emails are sent.
- Apply all Supabase migrations in order, through `20261221230000_operations.sql`, before deploying the new server. Local SQLite applies Drizzle migrations automatically.

## Branding, offers and website widget

Owners open **Business → Branding** to preview and save a welcome line, logo, one of six accent colours, ticket style and admission message. The browser resizes PNG, JPEG and WebP logos up to 5 MB to a small square WebP. Without a logo, the venue uses its initial. The public page retains Lumen attribution.

- A short address such as `/?venue=studio-six` is optional and permanent once saved. Existing company links still work. Pausing bookings hides both addresses and the widget.
- Choose a customer cancellation cutoff at showtime or 30 minutes, 1 hour, 2 hours or 24 hours before it. Final sale disables customer cancellation. When the deadline has passed, a new booking is final. Authorised managers and owners may still cancel an unused group before the start. Saved ticket designs and cancellation deadlines stay with the booking.
- Add up to 12 reusable codes with a 1–90% discount and optional expiry date inclusive in IST. Type one code after holding seats. The server checks the venue, expiry and settings revision, then applies the percentage to each seat after category pricing and rounds to whole rupees. Simulated payments and refunds use the discounted amount.
- Once bookings are open, copy the widget HTML to a site that permits iframes. It shows up to six available performances and opens the selected seating plan in a new tab. Sign-in and checkout stay on Lumen.

## Operations and support

- A new company's **Overview** tracks halls, event titles, scheduled shows and publication. Select an unfinished step to reach its editor. Owners control publication and can review branding and cancellation terms before opening.
- **My tickets → Updates & help** records new confirmations, check-ins and cancellations automatically. New badges clear for the ticket holder when the conversation opens, up to the last displayed update. Tracking starts at migration time. Existing bookings still support new questions, including after cancellation.
- Customers can ask their own venue for help, then follow up after a reply or reopen a resolved request. Keep private details and codes out of messages. Each conversation stays with its booking and is visible to the purchaser and the venue’s owners and managers. A request never changes the booking.
- **Business → Operations** refreshes every 30 seconds while active. Staff can search by booking ID, filter by status and reply or resolve with a reply. Pending cases appear oldest first, with a warning after 24 hours. The report counts group bookings, check-ins and cancellations recorded over the previous 24 hours. This is an in-app report. External email, SMS, uptime monitoring and on-call paging are not configured.
- Owners can page through the **Activity log** for booking, support, hall, schedule, publication, branding, team and voucher events. Entries are written with the action. The log excludes message bodies, customer contact details, voucher values and entry codes. Where available, staff actions show a short membership reference. Conversation text stays in the database with the booking.

## Reminders, waitlists and venue rewards

- **My tickets** shows booking confirmations, the next 24 hours of reminders and waitlist openings. Updates refresh every 30 seconds while Lumen is open and active. No email or SMS is sent. **Add to calendar** downloads an event with a one-hour reminder. Imported events must be updated or removed manually if plans change.
- For sold-out shows or seats on hold, sign in and choose **Join waitlist**. Open **My tickets** to leave or choose newly available seats after a cancellation or an expired hold. Joining gives no priority or reservation. Booking clears that show's waitlist entry for the buyer.
- After check-in and the end of a show, customers can leave or edit one star rating and topic per booking. **Business → Audience** summarises completed attendance, returning accounts, ratings, topics and upcoming waitlist demand per company.
- Under **Branding**, owners can enable a 10% member rate. After five distinct completed showtimes with check-in at the company, the customer can select the rate at checkout. Group size does not change the visit count.
- Under **Audience**, owners can issue a single-use 1–90% gift code or revoke an unused one. Share codes privately. Anyone with a valid code can redeem it at that company. Cancellation restores the code. Vouchers have no cash value. A booking accepts one discount across offers, gifts and the member rate.

## Reservations and entry

1. Sign in, select up to ten seats and choose **Hold seats**. Each account can have one active hold. It ends after five minutes or at showtime, whichever comes first. Returning to the same show restores the hold. Release it to change seats. A hold reserves inventory and checkout rechecks the price before confirming.
2. Choose **Confirm booking**. Open **My tickets → Show entry pass** to see one QR and manual code for the entire group. Keep these private. The first successful admission uses the pass for everyone.
3. Owners and managers open **Check-in** in the correct workspace. Scan with the camera over HTTPS, choose an image or enter the pass code. Camera and image decoding happen on the device. Validation needs an online connection. Check the event, hall, time and seats before choosing **Admit group**. Entry opens one hour before the start and closes at the scheduled end. Admit only after Lumen confirms success.
4. Within the agreed cancellation window, the purchaser can cancel an unused group in **My tickets**. Owners and managers can do the same under **Seat bookings**. This invalidates the pass, returns all seats and preserves the cancelled ticket in the purchaser's history. The simulator reverses the full test amount. Partial cancellations are unsupported.

## Test checkout and Finance

- Free demo booking is the default. After holding seats, choose **Test payment · UPI** or **Test payment · Card** to exercise the built-in simulator. No processor or external account is connected. The app never asks for payment credentials.
- **Simulate decline** records one decline per hold and leaves the seats on hold. **Test pay** confirms only the current server-calculated total. Lumen records the sale and issues the tickets in one transaction. Concurrent retries cannot create a second sale.
- Open **My tickets → View invoice** to print the itemised test document or save it as PDF. Cancellation of a test sale produces one refund for its original amount, dated at cancellation. The cancelled pass retains the refund timestamp even after resale.
- Owners and managers can open **Finance** to compare test activity with seat allocations. Date filters use transaction dates in IST, inclusive, up to 366 days. Totals and CSV exports follow the current search and activity filters. Refunds reduce net sales in their own period. Declines contribute zero. The booking value on **Overview** includes free reservations and represents the face value of seats for upcoming shows.
- This report checks Lumen's internal records only. No external settlement, real charge, money transfer or tax invoice is produced.

## Movies, events and ticket categories

1. Owners and managers can open **Events → Add event**. Set the title, event type, language, duration and poster style. Only the workspace sees an unscheduled draft. Edit or delete it before scheduling. Duplicate a scheduled title to make a new edition.
2. Choose **Schedule** and a hall, date and start time up to 366 days ahead. Use **Repeat** to copy the show to another date or hall. Shows cannot overlap in the same hall. An open booking page lists the show immediately. To reschedule an unsold future show, remove it and schedule a replacement. A booked show is locked.
3. Give the show one to eight categories. Blank prices follow the hall's seat rates. A flat category price of ₹50–₹5,000 overrides all seat prices for that booking. Categories share the same seats. Guests choose one category per booking. Discount eligibility is checked by venue staff. The pass and booking report retain the category and amount.
4. Lumen's original halls keep their demo rotation until the first custom show in each hall. That change keeps booked demo shows and reserves three hours for each. Removing the last custom performance restores the rotation. The older Sites client only supports demo shows. Use the Vercel site for custom events and their tickets.

## Start locally

Install Node.js 24 LTS with npm. Unzip the folder to a writable location, open a terminal in the folder containing `package.json` and run these commands.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). With no environment settings, the first API request applies migrations, creates `data/lumen.sqlite` and inserts sample data once. There are no required environment variables, third-party API keys or database servers. Internet access is needed for the initial npm installation. Movie artwork and fonts are bundled.

On Windows, Command Prompt works for both commands. If PowerShell blocks the npm script, use `npm.cmd ci` and `npm.cmd run dev`. If port 3000 is in use, run `npm run dev -- --port 3100` and open [http://localhost:3100](http://localhost:3100).

## Clerk development sign-in

This working copy uses `LUMEN_AUTH=clerk` in the ignored `.env.local`. Start it with `npm run dev`. For the same port as the setup session, use `npm run dev -- --hostname localhost --port 3117`. Open the printed address, choose **Sign in** or **Create account**, then continue with Google, an email code or a mobile verification code. The profile menu offers **Manage account** and **Sign out**. Clerk requires internet access.

On another machine, copy the variable names from `.env.example` and supply development keys for the same Clerk instance. Keep the secret key on the server. Configure Google, verified email codes and verified phone codes in the Clerk dashboard. Allow either identifier at registration and leave passwords disabled. In development, check **SMS → Settings** for India (+91) before testing delivery. If Tier C is locked, Clerk support must enable India before +91 delivery can work. The country picker alone does not indicate permission to deliver SMS. Existing members should sign in with their original method and verify the number under **Manage account** before using phone sign-in. Restart Next.js when changing modes, and rebuild before using `npm start`.

- Clerk mode uses a dedicated `data/clerk-development.sqlite` file. The public Worker and its Supabase bookings are independent. Run `npm run dev:classic` to use the previous local configuration, which can write to the shared Supabase database.
- The server checks the Clerk session and uses the Clerk user ID for ownership. The first visit saves a snapshot of the name and verified primary email when present. Phone-only profiles retain a reference and the final four digits locally. Clerk holds the full number. Each new profile starts as a regular user. Legacy cookies and demo logins have no effect in Clerk mode.
- To grant local access after confirming the account owner, run `npm run db:promote:clerk -- person@example.com`. This checks the current verified primary address in Clerk. Refresh the page and choose **Dashboard**. Shared database roles do not change.
- The app remembers a pending screening and up to ten seat labels in this tab for 15 minutes across sign-in. Availability is checked again before checkout. The selection does not reserve seats.

### Before a future hosted migration

Configure a production Clerk instance on a domain you control, with production Google credentials and approved redirect URLs. The separately bundled Worker needs its own Clerk session verification and a durable mapping from the production Clerk subject to each existing Lumen user ID. Verify ownership of both accounts before linking. Preserve booking references and roles and test the transition with a backup. Never promote users by email matching alone or enable test keys on the public Worker.

## Supabase

The public deployment uses **Movie Ticket App**. In Supabase Table Editor select the **lumen** schema. Accounts and sessions use the existing tRPC authentication in `lumen.users` and `lumen.sessions`, separate from Supabase Auth. Each row of `lumen.admissions` represents one seat. Group rows by `bookingId` for a reservation. Showtimes come from the rolling IST schedule in `src/server/schedule.ts`.

Both local server commands use Node's `--use-system-ca` to include trusted OS certificates when connecting over HTTPS. For standalone SQLite, omit all three cloud variables from the environment and Next.js environment files. Blank or partial settings fail configuration checks. Setting `LUMEN_DB` alone cannot override a configured cloud database. Automated tests use isolated databases and mocked network responses.

To use the same database locally in classic mode, follow these steps. Local changes will affect the hosted demo.

1. The connected project is already provisioned. For a fresh project only, run the SQL files in `supabase/migrations` in filename order then `supabase/seed.sql` in SQL Editor. The SQL assumes the standard Supabase pgcrypto extension in extensions.
2. Run `supabase/create-server-key.sql` privately in SQL Editor to issue a separate key. Copy the result into `LUMEN_SERVER_KEY` in `.env.local`. Only its hash is stored in the database.
3. Copy the project URL and publishable key from Supabase Connect into `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. See `.env.example`. Restart Next.js. Never prefix the server key with NEXT_PUBLIC or commit it. No service role key is required.
4. Run `supabase/verify.sql` in SQL Editor on the seeded database to check permissions, sessions, group booking and hall protections. It rolls back the test changes.

The server checks the session and role, validates showtimes and supplies the actor ID. The RPC requires a separate server secret. RLS denies direct client table access. Keep the lumen schema private. A single insert with a unique hall, start and seat combination protects group reservations. Database errors never trigger automatic failover to another store. The npm db commands target SQLite only.

To promote a verified registered user in Supabase, substitute their email and run this in SQL Editor, then sign in again.

```sql
update lumen.users set role='admin' where email='replace@example.test' and password is not null returning id;
```

## Demo accounts

The hosted site offers personal accounts at `/#register`. Sign in and open the account menu to reach **Dashboard** after your role is granted. The following shortcuts apply only when demo access is explicitly enabled for testing. The **Moviegoer** and **Admin** shortcuts log in directly through the same endpoint as the email form. These are public demo credentials.

| Role | Email | Password | Landing page |
| --- | --- | --- | --- |
| Moviegoer | guest@lumen.test | MovieNight1! | Movies or the booking in progress |
| Administrator | admin@lumen.test | CinemaDesk1! | /admin |

To use both roles simultaneously, open a private window for the second account. Normal tabs share a session cookie. **Create a new account** registers a regular user only. Use fictional details while trying the demo. The shared demo admin can inspect all booking details.

## Walkthrough

1. Open **Movies** or **Cinemas**. Search by title or filter by genre and screen format. Pick a movie, date, hall and showtime. Tomorrow usually has more choices late in the evening.
2. Drag horizontally for a full 360° orbit, drag vertically to change elevation and scroll to zoom. The curved arrows rotate 45° per click. Choose **Expand view** for more space. **Seat map** offers keyboard-accessible seat buttons. Light grey seats are available, mint seats are selected and dim grey seats are taken.
3. **Preview on select** starts on. Choosing a seat in either view takes you to its eye position. Look around 360° and use **Face screen** to reset the camera. **Confirm seat** returns with the seat selected. **Remove** drops just that seat. **Return to overview** returns directly to the 3D overview. To compare several seats, turn off automatic previews, select the seats, then choose **View from**. The previous and next controls switch between the selected seats without changing the booking.
4. Sign in if needed, choose **Hold seats**, review the price and choose **Confirm booking**. One booking reference covers the whole group. Check **My tickets** after refreshing. The demo records reservations without collecting money or issuing tickets for a real cinema.
5. Open the dashboard from an admin account. **Overview** shows totals for the upcoming programme. Physical seats count each hall once. Available tickets count unsold seats across all upcoming screenings. Choose a hall in the chart or a title under **Movie performance**. In **Seat bookings**, filter by hall, movie, IST date and showtime, then search by seat, customer, email or reference. Completed shows with bookings remain available in the date selector.
6. In **Cinema halls**, add a hall. It receives a generated 3D layout. Schedule a show in **Events**. The empty Indiranagar studio can also be used to test the deletion confirmation.

### Camera shortcuts

Focus the 3D viewer and use the left and right arrows to turn, up and down to tilt, + and − to zoom, and Home to reset. Escape leaves the expanded view first, then the seat preview. On touch screens, drag with one finger and use the zoom buttons.

## Development commands

| Command | Effect |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run db:seed` | Apply missing migrations and initialise an empty database |
| `npm run db:generate` | Generate a Drizzle migration after editing the schema |
| `npm run typecheck` | Run strict TypeScript checks |
| `npm test` | Run isolated tests with temporary SQLite databases |
| `npm run build` | Create the production Next.js app and optional Worker bundle |
| `npm start` | Serve the production Next.js build |
| `npm run db:promote -- name@example.com` | Give an existing, personally verified, locally registered account the administrator role |

The CLI scripts read environment variables from the shell. If you configure a custom `LUMEN_DB` in a Next.js environment file, export the same value in the terminal for CLI tasks. Run commands from the project root.

## Public access

The hosted site uses the Sites public audience for anonymous browsing and seat previews. Keep the same project ID and audience on future deployments. Lumen handles sign-in for reservations and My tickets. The hosted Worker disables demo accounts by default. Keep `LUMEN_DEMO=false` on the public site. Only a private test deployment should explicitly enable it. Local Next.js demo settings are independent. To grant admin access, verify the owner of a normal registered account before using the promotion procedure in the Supabase section.

## How the project fits together

| Location | Responsibility |
| --- | --- |
| `src/app` | Next.js App Router, server-side admin route guard, tRPC request handling and Tailwind CSS |
| `src/components` | Catalogue, showtimes, account flow, booking and confirmations |
| `src/components/theatre` | 3D seat layout, perspective camera, projection, pointer picking and accessible map |
| `src/components/admin` | Analytics charts, searchable seat register and hall management |
| `src/server/router.ts` | Typed procedures, role middleware, input validation and booking rules |
| `src/server/auth.ts` | Email login, salted password hashes, opaque database sessions and logout |
| `src/server/schema.ts`, `drizzle` | Drizzle tables, indexes and versioned SQLite migrations |
| `src/server/local.ts` | Node's built-in SQLite driver wired through Drizzle's SQLite proxy |
| `src/server/seed.ts`, `src/server/schedule.ts` | Sample halls and bookings, rolling theatre schedule |
| `src/lib` | Movie data, labels, India time formatting and tRPC client types |
| `hosted` | Optional hosted Worker entry and D1 adapter using the same React components and tRPC router |
| `tests` | Booking, persistence, role separation, camera and adapter checks |

The T3 implementation uses Next.js, TypeScript, React, tRPC, TanStack Query, Drizzle, Zod and Tailwind. It uses database-backed session authentication. Three.js handles the perspective camera, transforms and interpolation. A custom Canvas 2D renderer projects the 3D geometry and textures onto the screen, so WebGL is optional.

## Booking and camera behaviour

- **All-or-nothing checkout.** The primary key combines hall, UTC show start and seat. One multi-row SQL insert commits all selected seats together. A collision fails the entire attempt. The UI refreshes availability and keeps other valid selections. Selection itself never holds seats.
- **Live availability.** Same-browser tabs get a broadcast after confirmation. Other active seat viewers poll every 2.5 seconds and fetch again on focus. The server rechecks the hall, time, layout, price and seat uniqueness at checkout. Groups can book 1–10 distinct seats.
- **Private data.** Public availability shows unavailable seats and prices. Only the signed-in holder receives their hold identifier and expiry. Ticket queries use the authenticated user. Each admin procedure checks the current role, and direct visits to `/admin` require an admin session. Session cookies are HTTP-only, expire after seven days and are revoked at sign-out.
- **Hall changes.** Standard halls support 3–14 rows of 4–20 seats. Imported halls support 3–14 rows with up to 40 seats in a row. Active holds and admissions prevent hall deletion. Cancelled tickets retain a snapshot of the hall. At least one hall must remain. Deleting an empty hall also removes its generated showtimes. Names are unique ignoring ASCII case.
- **Demo programme.** The default Lumen schedule covers today and four more dates in Asia/Kolkata. A fixed rotation assigns five non-overlapping daily slots per hall. Started shows close automatically. The sample reservations are inserted on first use and eventually become history. To try a fresh programme without losing existing data, point `LUMEN_DB` at a new SQLite filename and restart the server.
- **Analytics.** Bookings count distinct references. Occupancy divides booked seats by total capacity across upcoming shows. Revenue sums face values in rupees. These are demo sales figures. The seat register retains past bookings.
- **3D preview.** The overview cuts away the nearest walls as you orbit. Seated previews turn around the eye position, with the side walls, ceiling, rear exits and other rows visible. Three.js rays intersect the closest chair in the current view, so rotated views preserve seat labels and availability. Standard geometry uses a 1.33 m row pitch, a 0.264 m rise per row and an eye height of 1.22 m above the tier. Screen aspect ratio depends on the format. Position, field of view and orientation ease between views, including mid-transition changes. Reduced-motion preferences skip the animation. All dimensions are illustrative. Preview distances and angles refer to the centre of the virtual screen.

## Storage and deployment

For SQLite installations, Next.js needs a writable persistent volume for the SQLite database and its WAL files. Keep the migrations directory alongside the app. Use a single database shared by all requests. The hosted Worker uses Supabase when configured. With all three cloud settings absent it uses D1. These stores are independent. The optional Worker bundle lives in `dist/server/index.js` after a build. No hosted account is needed to run the Next.js app.

**Before sharing beyond a trusted demo**, register your own account, verify its identity and use the local promotion command for SQLite or the SQL above for Supabase. Set `LUMEN_DEMO=false` on the server and restart to disable both shortcuts and demo sessions. Use HTTPS, add rate limiting and email verification, and review account recovery, data retention and backups before accepting real customer information. Use a fresh database and replace the sample records and artwork for a real venue. The project has no external payment processor, real refunds, real venue integration or email delivery.

Film art was generated for this demo. Showtimes, venues, ratings, customers and sales are illustrative. Font licences are in `public/fonts`.

## Import a seating plan

Open **Lumen Business → Cinema halls → Import plan** as an owner or manager. Choose a top-down PNG, JPEG or WebP up to 10 MB. Clear, repeated seat outlines or filled symbols work best. Crop unrelated diagrams and legends out first. The browser analyses the drawing locally. Only the reviewed positions and hall details are submitted when you choose **Create hall**.

1. Choose the edge closest to the screen. The default is **Bottom**. Check the dots against the chairs, including the ends of each row. If needed, change contrast in **Detection settings** and rescan before editing.
2. Tap a missing seat to add it or a dot to remove it. **Undo** reverses a correction. Adjust spacing in pixels between neighbouring seat centres if rows are grouped incorrectly. The reader estimates rows from neighbouring symbols and does not read printed seat numbers.
3. In **Preview 2D & 3D**, try **Seat map**, **Enlarge map** and the eye-level view. The screen is always shown at the top with row A nearest it. Seats are numbered left to right facing the screen. Check the inferred row labels before saving. Heights, screen size and distances are estimates. Walls, entrances and stair details are not reconstructed.
4. Enter the hall name, format and price. **Create hall** saves the layout. Schedule shows under **Events**. Existing halls and reservations keep their original seat labels. Use **Add hall** for a standard rectangle.

The imported coordinates are stored in `halls.layout`, ordered by row and seat, in hundredths of the typical centre spacing. A null value uses the original rectangular layout. Apply the second Supabase migration to existing cloud projects before deploying the importer. SQLite automatically applies the new Drizzle migration on startup.

## Vercel production

The Next.js project uses Node 24 and the existing hosted Lumen login. Configure `LUMEN_AUTH=lumen`, `LUMEN_DEMO=false`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `LUMEN_SERVER_KEY` in Vercel’s production environment. Store both keys as secrets. Use the same Supabase project as the public Worker to share accounts, shows and bookings. Sessions are specific to each host, so members must sign in on the new domain. Vercel rejects Clerk development mode and requires the shared database. Never deploy a local build containing development keys. Use a remote production build from the linked project.

## Seat pricing

Open Dashboard → Cinema halls → Set prices. Set the hall default or add up to 600 rules per hall, each in whole rupees from ₹50 to ₹5,000. Combine a row or seat with a recurring weekday, calendar date and/or showtime in IST. Choose **Add rule**, check the preview for an upcoming show and seat, then choose **Save prices**.

For matching rules, a seat takes priority over its row, then the hall. Within the same scope, a specific date takes priority over a weekday, then every day. A specific time wins within the same day choice. With no match the hall default applies. Customers review changed prices before confirmation. Tickets and reports use the amounts recorded per admission at booking.

Apply the dynamic seat pricing migration after the seating plan migration before releasing the new server. Existing halls keep their original default and start without rules.
