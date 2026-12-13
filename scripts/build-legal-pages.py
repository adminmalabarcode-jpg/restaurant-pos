# Builds public/terms.html, privacy.html and refund.html. Fill the TODO details in D, then run: python3 scripts/build-legal-pages.py
import html, pathlib
OUT = pathlib.Path(__file__).resolve().parent.parent / "public"
UPDATED = "13 December 2026"
# Details the owner must confirm. {{…}} are filled from here so they are easy to change in one place.
D = {
  "legal": "Malabar Code",
  "address": "",  # TODO: full business address (needed for Razorpay KYC)
  "email": "",  # TODO: support email
  "phone": "+91 62825 59238",
  "grievance": "The owner",  # TODO: grievance officer name
  "courts": "Kerala",  # TODO: city, e.g. "Kozhikode, Kerala"
  "refund_days": "7",
}

HEAD = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Malabar Code</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#141414">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="canonical" href="https://malabarcode.com/{slug}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
<style>
body{{margin:0;background:#f3f3f1;font-family:Inter,system-ui,sans-serif;color:#141414}}
a{{color:#c2410c}}a:hover{{color:#9a3412}}
a:focus-visible{{outline:3px solid #f97316;outline-offset:2px}}
.wrap{{max-width:820px;margin:0 auto;padding:0 24px;box-sizing:border-box}}
header{{border-bottom:1px solid #e4e4e0;background:rgba(243,243,241,.92);position:sticky;top:0}}
.bar{{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:68px;max-width:1200px;margin:0 auto;padding:0 24px}}
.brand{{display:flex;align-items:center;gap:10px;text-decoration:none;color:#141414;font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:20px}}
.mark{{width:36px;height:36px;border-radius:10px;background:#141414;color:#f97316;display:flex;align-items:center;justify-content:center;font-size:16px}}
h1{{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:clamp(34px,5vw,52px);letter-spacing:-.02em;line-height:1.05;margin:56px 0 8px}}
.upd{{color:#5c5c5c;font-size:14px;margin:0 0 28px}}
.card{{background:#fff;border-radius:24px;padding:8px 32px 28px;margin-bottom:48px}}
h2{{font-family:'Space Grotesk',sans-serif;font-size:22px;margin:32px 0 8px}}
p,li{{font-size:16px;line-height:1.65;color:#2e2e2e}}
ul{{padding-left:22px}}
.lead{{font-size:17px}}
nav.legal{{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px}}
nav.legal a{{text-decoration:none;color:#141414;background:#fff;border-radius:999px;padding:8px 16px;font-size:14px;font-weight:600}}
nav.legal a[aria-current]{{background:#141414;color:#fff}}
footer{{border-top:1px solid #e4e4e0;color:#5c5c5c;font-size:14px}}
footer .bar{{min-height:72px;flex-wrap:wrap}}
footer a{{color:#5c5c5c}}
@media (max-width:600px){{.card{{padding:4px 20px 20px}}}}
</style>
</head>
<body>
<header><div class="bar">
<a class="brand" href="/"><span class="mark">MC</span>Malabar Code</a>
<a href="https://app.malabarcode.com" style="color:#141414;text-decoration:none;font-weight:500">Log in</a>
</div></header>
<main class="wrap">
<h1>{title}</h1>
<p class="upd">Last updated {updated}</p>
<nav class="legal" aria-label="Policies">
<a href="/terms"{c_terms}>Terms of service</a>
<a href="/privacy"{c_privacy}>Privacy policy</a>
<a href="/refund"{c_refund}>Refunds and cancellation</a>
</nav>
<div class="card">
"""
FOOT = """
<h2>Contact</h2>
<p>{legal}<br>{address_line}Phone and WhatsApp: <a href="tel:+916282559238">{phone}</a><br>{email_line}In the app: Help and support</p>
</div>
</main>
<footer><div class="bar">
<span>© 2026 Malabar Code · malabarcode.com</span>
<span style="display:flex;gap:18px;flex-wrap:wrap"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refund">Refunds</a><a href="https://app.malabarcode.com">Log in</a></span>
</div></footer>
</body>
</html>
"""

TERMS = """
<p class="lead">These terms are the agreement between {legal} ("we", "us") and the business that uses Malabar Code ("you"). By creating an account, starting a trial or paying for a plan, you accept them.</p>

<h2>1. The service</h2>
<p>Malabar Code is online software for billing, stock, staff, appointments, rooms and reports for shops, restaurants, salons, lodges and clinics. It runs in a web browser at app.malabarcode.com. The features you get depend on your business type and your plan.</p>

<h2>2. Your account and your staff</h2>
<ul>
<li>We create your business account, or you start a free trial. You choose who in your business gets a login and what each person can do.</li>
<li>You are responsible for everything done with your logins. Keep passwords private and turn off logins of people who leave.</li>
<li>You must give correct business details, including your GSTIN or TRN where you use one on bills.</li>
</ul>

<h2>3. Free trial</h2>
<p>A new business can use Malabar Code free for 14 days unless we agree a different period. When the trial ends, billing is locked until you choose a plan. Your data stays and you can still view it.</p>

<h2>4. Plans, prices and payment</h2>
<ul>
<li>Plans are paid in advance, for one month or one year. Prices are shown in the app under Plan and billing and on your quotation. GST is added where it applies.</li>
<li>You can pay online through Razorpay (UPI, card, net banking) or by bank transfer. We send a tax invoice for every payment.</li>
<li>Paying before your plan ends adds the new period to the end of the current one, so you lose no days.</li>
<li>Plans do not renew automatically. We remind you before the end date.</li>
<li>We may change prices for future periods. A change never affects a period you have already paid for, and we tell you at least 30 days before it applies to you.</li>
</ul>

<h2>5. When a plan ends or is not paid</h2>
<p>When your paid period or trial ends, creating new bills is locked. You can still sign in and see your reports. Paying unlocks billing straight away. If you do not pay for 90 days after the end date, we may close the account after telling you; see "Your data" below.</p>

<h2>6. Your data</h2>
<ul>
<li>The data you enter (items, bills, customers, patients, guests, staff) belongs to you. We use it only to run the service for you and as our <a href="/privacy">privacy policy</a> says.</li>
<li>For the personal data of your own customers, patients and guests, you decide what is collected and why. We process it for you and on your instructions. You are responsible for having a lawful reason to collect it and, where needed, their consent.</li>
<li>You can download reports from the app, and we give you a full copy of your data in a common format (such as Excel or CSV) when you ask. When an account is closed we keep the data for 90 days so you can take a copy, then delete it, except records the law requires us to keep.</li>
</ul>

<h2>7. Acceptable use</h2>
<p>Do not use Malabar Code to break the law, to send spam, to store data you have no right to hold, to try to reach other businesses' data, or to copy, resell or reverse-engineer the software. We may suspend an account that does any of these, after telling you where we can.</p>

<h2>8. Support and availability</h2>
<p>We give support through Help and support in the app, WhatsApp and phone during working hours. We work to keep the service running all the time and back up data, but we cannot promise it will never be interrupted, for example during maintenance or a fault at our hosting or internet providers. Keep paper or offline records where your business cannot stop for an outage.</p>

<h2>9. Third-party services</h2>
<p>Some features use other companies' services, such as Razorpay for payments, Booking.com and Agoda through a channel manager for lodges, and WhatsApp for messages. Their own terms apply to them, and we are not responsible for their service.</p>

<h2>10. Liability</h2>
<p>Malabar Code is a tool; you remain responsible for your bills, tax filings and business decisions. Check tax rates and reports before you file returns. To the extent the law allows, our total liability for any claim is limited to the fees you paid us in the 12 months before the claim, and we are not liable for indirect loss such as lost profit or business.</p>

<h2>11. Ending the agreement</h2>
<p>You can stop using Malabar Code at any time; see our <a href="/refund">refund and cancellation policy</a>. We can end the agreement with 30 days' notice, or straight away if you seriously break these terms.</p>

<h2>12. Changes to these terms</h2>
<p>We may update these terms. We will show the new date at the top and tell you in the app or by WhatsApp or email before a material change takes effect.</p>

<h2>13. Law and disputes</h2>
<p>These terms are governed by the laws of India. Disputes are first discussed with us in good faith; if that fails, the courts in {courts} have jurisdiction.</p>
"""

PRIVACY = """
<p class="lead">This policy explains what personal data {legal} ("we") collects, why, who we share it with and the choices you have. It follows India's Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000.</p>

<h2>1. Who this covers</h2>
<ul>
<li><strong>People who use the app:</strong> business owners and their staff.</li>
<li><strong>People who contact us:</strong> through the website, WhatsApp, phone or a demo request.</li>
<li><strong>Your customers, patients and guests:</strong> businesses enter their details into Malabar Code. For that data the business decides what is collected and why; we only process it for the business. Ask that business about your data first; we will help them answer you.</li>
</ul>

<h2>2. What we collect</h2>
<ul>
<li><strong>Account details:</strong> name, phone number, email, role and business name, address, GSTIN or TRN.</li>
<li><strong>Business data you enter:</strong> items, bills, stock, appointments, rooms, patients and the like.</li>
<li><strong>Support messages:</strong> what you write in Help and support and any screenshots you attach, with the screen, device and browser you were using.</li>
<li><strong>Technical data:</strong> sign-in times, app errors with the page and browser they came from, and basic logs our hosting keeps for security.</li>
<li><strong>Payments:</strong> plan, amount, date and payment reference. Card, UPI and bank details are entered on Razorpay's page and are not stored by us.</li>
</ul>

<h2>3. Why we use it</h2>
<ul>
<li>To run the app, keep accounts secure and show each business only its own data.</li>
<li>To answer support requests, fix errors and improve the app.</li>
<li>To bill for plans, issue tax invoices and keep accounting records the law requires.</li>
<li>To send service messages, such as plan reminders and replies to your requests. We send marketing messages only if you agree, and you can stop them at any time.</li>
</ul>
<p>We do not sell personal data, and we do not use your business data to advertise to your customers.</p>

<h2>4. Who we share it with</h2>
<p>Only with service providers who help us run Malabar Code, under contracts that keep the data confidential:</p>
<ul>
<li>Supabase: database and sign-in, stored in Mumbai, India.</li>
<li>Vercel: hosting of the app and website.</li>
<li>Razorpay: online payments.</li>
<li>Messaging and email providers, when a business uses WhatsApp or email features or we send you alerts.</li>
<li>A channel manager, only for lodges that connect Booking.com or Agoda.</li>
</ul>
<p>We also share data when the law requires it, for example with tax authorities or on a valid court order.</p>

<h2>5. How long we keep it</h2>
<p>We keep account and business data while the account is active. After an account is closed we keep it for 90 days so the business can take a copy, then delete it. We keep invoices and payment records for 8 years for tax law. App error logs are kept for 30 days.</p>

<h2>6. Security</h2>
<p>Data travels over encrypted connections (HTTPS). Passwords are stored as one-way hashes that nobody, including us, can read. Each business can reach only its own records, and our team sees a business's bills and settings only when the business turns on support access, which ends by itself after 24 hours and is logged.</p>

<h2>7. Your rights</h2>
<p>You can ask us to tell you what personal data we hold about you, to correct or complete it, to delete it when it is no longer needed, and to withdraw a consent you gave. You can also name another person to act for you if you die or cannot act. Write to the grievance officer below; we reply within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India.</p>

<h2>8. Cookies</h2>
<p>The app uses only the cookies needed to keep you signed in. The website does not use advertising or tracking cookies.</p>

<h2>9. Children</h2>
<p>Malabar Code is for businesses. We do not knowingly collect data from children ourselves. Clinics and other businesses that record details of children are responsible for the consent of a parent or guardian.</p>

<h2>10. Grievance officer</h2>
<p>{grievance}, {legal}<br>{email_line}Phone and WhatsApp: {phone}</p>

<h2>11. Changes</h2>
<p>We will show the new date at the top of this page and tell users in the app before a material change takes effect.</p>
"""

REFUND = """
<p class="lead">You pay for Malabar Code in advance, by the month or the year. This page explains how to cancel and when you get money back.</p>

<h2>1. Free trial first</h2>
<p>Every business can try Malabar Code free for 14 days before paying, so you can check that it fits your work.</p>

<h2>2. Cancelling</h2>
<ul>
<li>Plans do not renew automatically, so there is nothing to cancel to stop future charges: simply do not pay for the next period.</li>
<li>To close your account, message us in Help and support, on WhatsApp or by email. You keep full use until the end of the period you paid for.</li>
<li>Ask us for a full copy of your data before the account closes. We keep it for 90 days after closing, then delete it.</li>
</ul>

<h2>3. Refunds</h2>
<ul>
<li><strong>First payment:</strong> if Malabar Code is not right for you, ask within {refund_days} days of your first paid plan and we refund it in full.</li>
<li><strong>Later payments:</strong> monthly and yearly plans are not refunded once the period has started. Your plan stays active until its end date.</li>
<li><strong>Paid twice, or charged the wrong amount:</strong> we refund the extra amount in full.</li>
<li><strong>Service down for us:</strong> if the app is unavailable through our fault for more than 3 days in a row, we add the lost days to your plan, or refund them if you prefer.</li>
<li>Setup, training and on-site visit fees are not refunded once the work is done.</li>
</ul>

<h2>4. How refunds are paid</h2>
<p>We return the money to the same account, card or UPI ID you paid from. We start the refund within 2 working days of approving it; it usually reaches you in 5 to 7 working days, depending on your bank. We issue a credit note against the invoice.</p>

<h2>5. Delivery</h2>
<p>Malabar Code is online software; nothing is shipped. Your plan is active as soon as the payment succeeds, and the invoice appears in Plan and billing in the app.</p>

<h2>6. How to ask</h2>
<p>Send your business name, invoice number and the reason through Help and support in the app, or on WhatsApp at {phone}{email_tail}.</p>
"""

pages = [
  ("terms", "Terms of service", "The terms for using Malabar Code billing software.", TERMS),
  ("privacy", "Privacy policy", "What personal data Malabar Code collects, why, and your rights.", PRIVACY),
  ("refund", "Refunds and cancellation", "How to cancel Malabar Code and when you get a refund.", REFUND),
]
D["address_line"] = f"{D['address']}<br>" if D["address"] else ""
D["email_line"] = f'Email: <a href="mailto:{D["email"]}">{D["email"]}</a><br>' if D["email"] else ""
D["email_tail"] = f', or by email to <a href="mailto:{D["email"]}">{D["email"]}</a>' if D["email"] else ""
for slug, title, desc, body in pages:
    cur = {f"c_{s}": (' aria-current="page"' if s == slug else "") for s, *_ in pages}
    page = HEAD.format(title=title, desc=desc, slug=slug, updated=UPDATED, **cur) + body.format(**D) + FOOT.format(**D)
    (OUT / f"{slug}.html").write_text(page)
    print(slug, len(page))
