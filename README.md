# RestroQR: QR table ordering

Customers scan the QR code on their table, browse the menu on their phone, place orders and see the running bill.
Orders appear instantly on the restaurant's dashboard with the table number. The owner manages the menu, tables,
bills and customers, and sees a sales dashboard.

| Part | Tech |
|---|---|
| Backend | ASP.NET Core Web API (.NET 9), EF Core, PostgreSQL, SignalR (live updates), JWT auth, QuestPDF (bill PDFs) |
| Frontend | React + Vite + TypeScript + Tailwind CSS, Recharts |
| Database (local) | PostgreSQL 17 in Docker |

## Run it on your Mac

You need Docker Desktop, the .NET 9 SDK and Node.js 20 or newer.

```bash
# 1. Database (first time creates it; data is kept in a Docker volume)
docker compose up -d

# 2. API  → http://localhost:5080   (API explorer: http://localhost:5080/scalar)
cd backend/RestroQR.Api
dotnet run

# 3. Website → http://localhost:5173   (in a second terminal)
cd frontend
npm install     # first time only
npm run dev
```

On first start the API creates the tables, a sample menu, 12 tables with QR codes, the owner account
and **60 days of demo sales** so the dashboard has data. Demo data is created only in Development.

| What | Where |
|---|---|
| Owner dashboard | http://localhost:5173/admin |
| Login (dev) | `owner@restro.local` / `Owner@123` (change it in Settings) |
| Customer menu | open any QR code, or **Tables & QR codes → open menu** icon |

### Test with a real phone
Your phone must be on the same Wi-Fi. Open the dashboard using your Mac's Wi-Fi address,
e.g. `http://192.168.1.6:5173/admin` (Vite prints it as "Network"). QR codes then point to that address, so scanning
one with your phone opens the menu.

### Start fresh (remove demo data)
```bash
docker compose down -v && docker compose up -d
```
Set `"DemoData": false` in `backend/RestroQR.Api/appsettings.Development.json` first if you want an empty restaurant.

## Features

**Customer (phone)**
- Menu with categories, search, veg filter, photos, bestseller tags, sold-out labels
- Options such as Half / Full, and cooking instructions
- Cart with item total, GST, service charge and amount to pay
- Name and mobile asked once, then remembered on that phone
- Live order status (Received → Preparing → Ready → Served)
- Order more onto the same bill, call a waiter, request the bill
- **Combos & deals** row (combos can be ordered; upcoming deals show "coming soon")
- **Order-ready alert** with sound and vibration when the kitchen marks an order ready or completed
- **Bills:** view the running bill and final tax invoice, download the **PDF**, see **My bills** from every visit
- Light / dark mode

**Restaurant dashboard (phone, tablet or PC)**
- **Live orders**: new orders appear instantly with a sound. Accept → Preparing → Ready → Served, or reject. Alerts for waiter calls and bill requests
- **Combos & deals**: create bundles at a special price or announce deals, with start/end dates
- **Bill status**: Paid / Pending (pay later) / Cancelled / Refunded, with a filterable bill history
- **Send bills**: view the invoice, download the PDF, or send on WhatsApp (shares the PDF from a phone)
- **Tables & bills**: every table's status and running total. Open a bill, add a discount, record how they paid (cash / UPI / card), print the receipt (CGST/SGST split)
- **Sales dashboard**: net sales, bills, average bill, dishes sold, customers (new vs returning), discounts and cancellations, all compared with the previous period. Revenue trend, most and least ordered dishes, dishes never ordered, sales by category, busiest hours and days, payment methods, top tables, top customers. Date presets or a custom range. CSV export
- **Menu**: add, edit or delete categories and dishes, prices, photos, options, veg flag, position. Instant sold-out switch
- **Customers**: search, sort by spend / visits / recent; each customer's favourite dishes and visit history
- **Tables & QR codes**: add one or many tables, print all QR codes (A4 sheet), regenerate a QR if one is misused
- **Settings**: restaurant name, logo, GST %, service charge, GSTIN, bill footer, accept-orders on/off, staff accounts, change password

**Staff roles**

| Role | Can use |
|---|---|
| Owner | everything, including staff accounts |
| Manager | everything except staff accounts |
| Waiter | live orders, tables & bills, sold-out switch |
| Kitchen | live orders, sold-out switch |

## How it's built (important rules)

- **Prices are always calculated on the server** from the database, never trusted from the phone.
- Each table's QR contains a random secret token (`/t/<token>`), not the table number, so people can't order for other tables.
- One open bill per table at a time (enforced by a database index), even if two people at the table order at the same moment.
- Order items store a copy of the name and price, so editing the menu never changes old bills or reports.
- Deleting a dish or table hides it but keeps its history for reports.
- Public endpoints are rate-limited.

## Project structure

```
RestroQR/
├── docker-compose.yml               PostgreSQL for local development
├── backend/RestroQR.Api/
│   ├── Domain/Entities.cs           data model
│   ├── Data/                        DbContext, migrations, seed + demo data
│   ├── Services/                    ordering & billing, analytics, JWT, QR, image storage
│   ├── Services/Payments/           (future) online payment interface, not active
│   ├── Controllers/                 public (customer) + admin endpoints
│   └── Hubs/RestaurantHub.cs        SignalR live updates
└── frontend/src/
    ├── customer/CustomerApp.tsx     the QR menu
    ├── admin/                       dashboard pages
    ├── components/ui.tsx            shared UI
    └── lib/                         API client, types, formatting
```

## Deploy for free (demo link for your friend)

You'll use three free services: **GitHub** for the code, **Neon** for the PostgreSQL database (free, doesn't expire), and **Render** to run the app (free web service).
Render builds the `Dockerfile` in this repo: the website and API run as one app, so you get **one link** for everything.

### 1. Put the code on GitHub
```bash
cd /path/to/RestroQR
git push -u origin main          # remote: https://github.com/coolDatageek/QRCodeRestro
```
When asked to log in, use the **coolDatageek** account. For the password, paste a personal access token
(GitHub → Settings → Developer settings → Personal access tokens → *Generate new token (classic)* → tick `repo`).

### 2. Create the free database (Neon)
1. Sign up at **https://neon.tech** (Google/GitHub login works).
2. Create a project. Pick region **Asia Pacific (Singapore)**, the closest to India.
3. On the dashboard click **Connect**, then copy the connection string. It looks like
   `postgresql://user:password@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`

### 3. Run the app (Render)
1. Sign up at **https://render.com** with your GitHub account and allow it to see the `QRCodeRestro` repo.
2. Click **New → Blueprint**, pick the repo. Render reads `render.yaml` and asks for three values:

   | Setting | What to enter |
   |---|---|
   | `ConnectionStrings__Default` | the Neon connection string from step 2 |
   | `App__PublicBaseUrl` | `https://restroqr.onrender.com` (your service address; see the note below) |
   | `Seed__OwnerPassword` | a password for the owner login, e.g. `Demo@2026` |

3. Click **Apply**. The first build takes about 5–8 minutes. When it says **Live**, open your link.

**Note on the address:** Render shows your address at the top of the service page. If it isn't exactly `https://restroqr.onrender.com`
(the name may be taken), go to **Environment**, set `App__PublicBaseUrl` to the real address and save. Render redeploys
automatically. This address is what the **QR codes** point to, so it must be right.

### 4. Send the demo to your friend
- **Link:** `https://<your-app>.onrender.com`. The home page shows 3 table QR codes to scan, plus a button to the dashboard.
- **Dashboard login:** `owner@restro.local` and the password you chose. Send it to them privately.
- Best experience: dashboard open on a laptop, QR scanned with a phone. Orders appear live with a sound.

### Things to know about the free plan
- **It sleeps after 15 minutes of no visitors.** The first visit after that takes about 50 seconds to wake up. Open the link yourself a minute before showing it.
- **Uploaded photos are temporary.** Photos uploaded in the dashboard are lost when the app restarts or redeploys.
  The sample dish photos are part of the code, so they always stay. For real use, switch image storage to Cloudinary or S3.
- **Every `git push` to `main` redeploys automatically.**
- Want the sales dashboard full of example data for the demo? In Render → Environment set `Seed__DemoData` = `true`
  **before the first start** (it only fills an empty database).

### For the real restaurant later
- Set `App__DemoMode` = `false` so the home page doesn't show QR codes publicly (it then goes straight to the dashboard).
- Use a paid always-on plan (Render Starter ~$7/month) so it never sleeps, and add your own domain.
- Change the owner password in **Settings** and add staff accounts.

### Run the production build on your Mac (optional check)
```bash
docker build -t restroqr .
docker run -p 8090:8080 -e ConnectionStrings__Default="postgresql://…" -e Jwt__Key="any-32+-character-secret-value-here" \
  -e App__PublicBaseUrl="http://localhost:8090" -e App__DemoMode=true -e Seed__OwnerPassword="Demo@1234" restroqr
```

## Online payments (future)

Not enabled. Bills are paid at the counter and staff record the method when closing the bill.
Everything needed to add Razorpay / UPI later is in place:
- `Payment` table with `Gateway`, `GatewayOrderId` and `GatewayPaymentId` columns
- `Services/Payments/IPaymentGateway.cs`: the interface to implement, with step-by-step notes
- a `Payments` section in `appsettings.json` (`Enabled: false`)
