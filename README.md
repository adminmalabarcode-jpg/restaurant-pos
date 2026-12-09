# Restaurant POS — Phase 1–2

Billing for dine-in, takeaway and delivery: menu with photos, tables, open/held bills,
KOT slips, settle with Cash / UPI / Card / Split, and 80 mm bill printing.
Built with **Next.js 15 + Tailwind CSS 4 + Supabase**. Works on desktop, tablet and phone (installable as a PWA).

## What's in this phase

| Screen | Path | What it does |
| --- | --- | --- |
| Login / sign-up | `/login` | Email + password. The first account creates the restaurant and becomes the owner. |
| POS billing | `/pos` | Order type tabs, category chips, search, menu cards (photo on/off from Settings), cart with per-item notes and an order note, **Hold**, **Send KOT**, **Settle**. |
| Settle dialog | (on `/pos`) | Discount, GST, Cash (quick amounts + change), UPI, Card, Split. Totals are recalculated on the server. |
| Tables | `/tables` | Free / occupied / bill-printed per table, live. Tap a free table to start an order, a busy one to open its bill. |
| Open bills | `/held` | All open and held bills, live. Open, reprint or (owner/manager) cancel. |
| Menu | `/menu` | Categories, dishes, price, veg/non-veg, photo upload, **available / sold-out switch**. |
| Settings | `/settings` | Image toggles (POS and guest QR), auto-print bill, send KOT on settle, GST %, delivery charge, bill header/footer, tables and areas. |
| Bill / KOT print | `/print/bill/[id]`, `/print/kot/[id]` | 80 mm thermal layout. Printed from a hidden frame so the cashier never leaves the POS. |

Already in the database for the next phases: `kot_tickets` (kitchen display, realtime on),
table `qr_token` (guest QR ordering), `feedback`, `payments.method = 'online'` (Razorpay), delivery fields.

## Setup (about 15 minutes)

1. **Create a Supabase project** at <https://supabase.com> (free plan is fine for testing).
2. **Create the database**: Supabase dashboard → *SQL Editor* → run
   `supabase/migrations/0001_init.sql`, then `0002_lock_down_function_access.sql`.
   (Already done on the live project `restaurant-pos`, Mumbai region.)
3. **Environment**: copy `.env.example` to `.env.local` and fill in
   *Project URL* and *anon public key* from *Project Settings → API*.
4. **(Optional, for quick testing)** Supabase → *Authentication → Providers → Email* → turn off
   "Confirm email", so new accounts can sign in straight away.
5. Install and run (Node.js 20 or newer):

   ```bash
   npm install
   npm run dev
   ```

   Open <http://localhost:3000>, create an account, enter the restaurant name.
   Tick "Add a sample menu" to get 12 dishes and 12 tables to try with.

## Going live (free to start)

- Push this folder to GitHub, then import it in **Vercel** (or Cloudflare Pages).
  Add the same two environment variables there.
- Add your domain in Vercel.
- When a real restaurant starts using it daily, move Supabase to the Pro plan
  (free projects pause after a week with no activity).

## Printing

- Use an 80 mm thermal printer set as the computer's default printer.
- Chrome shows a print dialog each time. To print silently on the counter PC,
  start Chrome with `--kiosk-printing`.
- Android tablet: install a thermal printer app such as RawBT and choose it in the print dialog.

## How the money logic works

- The app never writes orders directly. It calls two database functions:
  - `save_order` — creates or updates a bill, re-reads prices from the menu, computes GST and
    delivery charge, and (when asked) creates a KOT containing **only the new quantities**
    since the last KOT.
  - `settle_order` — applies the discount, recalculates the total, records payments and refuses
    if the payment is less than the total.
- Row-level security keeps every restaurant's data separate. Staff can only read their own
  restaurant; menu and settings changes need the owner or manager role.

## Known limits in this phase

- Reducing an item after its KOT was sent does not send a "cancel" slip to the kitchen yet
  (comes with the kitchen display in phase 3).
- Staff invitations (adding cashier/waiter logins) come in a later phase; today the owner account
  is used on every device.
- Reports are not built yet.

## Next phases (build order)

3. KOT + kitchen display (realtime, Start → Ready → Served)
4. Guest QR ordering + Razorpay payment (pay first, then bill prints and KOT goes to kitchen)
5. Guest feedback and notes after serving (shown when the kitchen marks the order Served)
6. Delivery orders and riders
7. Reports (sales + feedback) and staff accounts

---

## മലയാളത്തിൽ — ചുരുക്കത്തിൽ

1. supabase.com-ൽ ഒരു ഫ്രീ പ്രോജക്റ്റ് ഉണ്ടാക്കുക.
2. SQL Editor-ൽ `supabase/migrations/0001_init.sql` മുഴുവനും പേസ്റ്റ് ചെയ്ത് Run ചെയ്യുക.
3. `.env.example` എന്ന ഫയൽ `.env.local` എന്ന് കോപ്പി ചെയ്ത്, Supabase-ലെ URL-ഉം anon key-ഉം അതിൽ ചേർക്കുക.
4. `npm install`, പിന്നെ `npm run dev`. ബ്രൗസറിൽ localhost:3000 തുറക്കുക.
5. അക്കൗണ്ട് ഉണ്ടാക്കി റെസ്റ്റോറന്റിന്റെ പേര് കൊടുക്കുക. "sample menu" ടിക്ക് ചെയ്താൽ ടെസ്റ്റ് ചെയ്യാനുള്ള മെനുവും ടേബിളുകളും തനിയെ വരും.

## Sample dish photos

The sample menu of "Hotel Malabar" uses photos from Wikimedia Commons, linked directly
(Creative Commons licences, mostly CC BY-SA — credit the photographer if you show them publicly).
Replace them with your own photos from **Menu → Edit dish → Add a photo** before going live.

| Dish | Commons file |
| --- | --- |
| Chicken Biryani | File:Malabar chicken biriyani.jpg |
| Mutton Biryani | File:Hyderabadi mutton biryani.jpg |
| Veg Biryani | File:Hyderabadi Vegetable Biryani.jpg |
| Kerala Porotta | File:Malabar Porotta.jpg |
| Chicken 65 | File:Chicken 65 (Dish).jpg |
| Gobi Manchurian | File:Gobi manchurian.jpg |
| Appam | File:Appam (Kerala dish).jpg |
| Paneer Butter Masala | File:Paneer Butter Masala.jpg |
| Fish Curry Meals | File:Fish meals of Kerala.jpg |
| Fresh Lime Soda | File:Lemon lime soda.jpg |
| Sulaimani | File:SULAIMANI TEA.jpg |
| Beef Fry | File:Traditional Beef Ularthiyathu.JPG |

If a linked photo ever fails to load, the card falls back to the dish's initials.

## Business types (restaurant, shop, salon)

One app, three kinds of business. Pick the type when you create the business, or change it later in **Settings → Business and features**.

| | Restaurant | Shop / Hardware | Salon / Spa |
|---|---|---|---|
| Item list is called | Menu | Products | Services |
| Counter order is called | Takeaway | Counter sale | Walk-in |
| Dine-in, tables, KOT, kitchen screen | on | off | off |
| Delivery | on | on | off |

Every feature can be switched on or off per business. Each item has its own GST rate (or uses the default), HSN/SAC code and unit (nos, kg, bag, sqft, cft…). Turn on **Allow 2.5, 0.75…** for items sold by weight or length. The printed bill splits CGST/SGST by rate and shows HSN and the customer's GSTIN.

Customers are saved automatically from the phone number on a bill; the **Customers** page shows visits and spend.

The sample GST rates and HSN codes for the shop and salon are examples only. Check them with your accountant before using them on real bills.

## Staff logins

The owner opens **Staff → Invite staff**, enters the person's email, picks a job (Cashier, Waiter, Kitchen, Stylist, Store keeper…) and ticks what they can do. The person opens the app, taps **Create an account** and signs up with that email; they join automatically. The owner can edit permissions, turn access off or remove a person at any time.

Permissions: make bills, take payment, give discount, cancel bills, kitchen screen, cash shift, reports, edit items, settings, edit customers. The owner can do everything. Payment, discount, cancel, shift and report actions are checked in the database, not only hidden in the app.

Keep **Confirm email** turned on in Supabase → Authentication → Sign In / Providers, so nobody can sign up with a staff member's email before they do.

## Control Center (super admin)

The software provider signs in at **/admin/login** (separate from the business login at /login). Business owners and staff never see it. Super admins are listed in `platform_admins`; manage them in **Control Center → Settings → Super admins** (the account must exist first).

- **Overview:** businesses, sales today across all businesses, a 14-day sales chart, plans ending soon, locked businesses, owners who have not signed up.
- **Businesses:** cards or list with search and filters; create a business for an owner's email with type, plan, end date, features and staff limit.
- **Business page:** usage, plan (+1 month / +1 year, no end date), feature switches that apply at once, type and staff limit, pause / activate, copy an invite message for the owner.
- **Settings:** support contact shown to businesses, super admins, sign-in addresses.

Anyone can still sign up at /login and start a **14-day free trial** (one business per person). When a trial or plan ends, or a business is paused, billing locks; data and reports stay readable. Owners cannot change their own type, plan, features or limits; the database enforces this. Inside a business, a page only opens if its feature is on for that business and allowed for that person.

Each business chooses its own colours (buttons and side bar) and logo in **Settings → Colours and logo**.

## Clinic / hospital (preview screens)

A fifth business type. The super admin creates a clinic, picks its categories (dental, eye, general,
pediatrics… one or many) and switches on clinic add-ons (online booking, WhatsApp, consent forms,
pharmacy, lab orders, insurance/TPA, multi-branch, doctor mobile view, offline mode).

| Screen | Path | Who sees it |
| --- | --- | --- |
| Today's queue | `/clinic/queue` | Front desk, nurse |
| My patients (phone) | `/clinic/doctor` | Doctors |
| Appointments | `/clinic/appointments` | Front desk |
| Consultation | `/clinic/consult` | Doctors — panel follows the categories (tooth chart, refraction, growth, pregnancy, vitals) |
| Billing | `/clinic/billing` | Front desk, pharmacy |
| Patients | `/clinic/patients`, `/clinic/patients/[id]` | Front desk; medical notes need "Medical records" |
| Lab orders | `/clinic/lab` | Lab, doctors (add-on) |
| Pharmacy | `/clinic/pharmacy` | Pharmacy (add-on) |
| Reports | `/clinic/reports` | Owner |
| Getting started, Doctors, User rights | `/clinic/setup`, `/clinic/doctors`, `/clinic/rights` | Owner |
| Patient booking page | `/visit/[slug]` | Public |

Run `supabase/migrations/0028_clinic_foundation.sql` first. These screens show sample data; patient
records, tokens, visits and prescriptions get their own tables in the next step.
