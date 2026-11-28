# RestroQR: QR table ordering

Customers scan the QR code on their table, browse the menu on their phone, place orders and see the running bill.
Orders appear instantly on the restaurant's dashboard with the table number. The owner manages the menu, tables,
bills and customers, and sees a sales dashboard.

| Part | Tech |
|---|---|
| Backend | ASP.NET Core Web API (.NET 9), EF Core, PostgreSQL, SignalR (live updates), JWT auth |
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

**Restaurant dashboard (phone, tablet or PC)**
- **Live orders**: new orders appear instantly with a sound. Accept → Preparing → Ready → Served, or reject. Alerts for waiter calls and bill requests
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

## Going live

1. **Database**: create a managed PostgreSQL database (Neon, Supabase, Azure, AWS RDS…).
2. **Build the website into the API** so you deploy just one app:
   ```bash
   cd frontend && npm ci && npm run build      # outputs into backend/RestroQR.Api/wwwroot
   cd ../backend/RestroQR.Api && dotnet publish -c Release -o out
   ```
3. **Host the API** (Azure App Service, Render, Railway or a VPS) over **HTTPS** with these environment variables:

   | Variable | Example |
   |---|---|
   | `ASPNETCORE_ENVIRONMENT` | `Production` |
   | `ConnectionStrings__Default` | `Host=...;Database=...;Username=...;Password=...;SSL Mode=Require` |
   | `Jwt__Key` | a long random string (at least 32 characters) |
   | `App__PublicBaseUrl` | `https://order.yourrestaurant.com` (printed in the QR codes) |
   | `Seed__OwnerEmail` / `Seed__OwnerPassword` | first owner login (only used when no staff exist) |

4. Open **Tables & QR codes**, then **Print all QR codes**, and stick one on each table.

Notes:
- Menu photos are saved to `wwwroot/uploads` on the server. On hosts whose disk is wiped on every deploy
  (Render free tier, containers), switch `IImageStorage` to Cloudinary, S3 or Azure Blob.
- Run the API as a **single instance**. To run several instances, add a SignalR backplane (Redis or Azure SignalR).

## Online payments (future)

Not enabled. Bills are paid at the counter and staff record the method when closing the bill.
Everything needed to add Razorpay / UPI later is in place:
- `Payment` table with `Gateway`, `GatewayOrderId` and `GatewayPaymentId` columns
- `Services/Payments/IPaymentGateway.cs`: the interface to implement, with step-by-step notes
- a `Payments` section in `appsettings.json` (`Enabled: false`)
