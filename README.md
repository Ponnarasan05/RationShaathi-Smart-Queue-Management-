# 🏪 RationShaathi – Smart Ration Queue Management System

**Reducing waiting time at ration shops through smart digital token management.**

## 🌐 Live Demo

🚀 **Try the application:** [RationShaathi – Live Demo](https://rationshaathi-smart-queue-management.onrender.com/)

## 📌 About the Project

RationShaathi is a web-based smart ration queue management system designed to reduce long waiting queues at public distribution system (PDS) ration shops.

The application allows customers to register, log in, book ration distribution slots and receive digital queue tokens. Administrators can manage queues, monitor inventory and record ration distribution.

Our goal is to make ration distribution more organized, transparent and convenient.

## 🎯 Problem Statement

People often spend a long time waiting in queues at ration shops. This creates inconvenience, wastes time and makes ration distribution difficult to manage.

## 💡 Our Solution

RationShaathi provides a digital token and time-slot booking system.

- Customers can book their ration distribution slots online.
- Each booking receives a unique token.
- Customers can check their booking and queue status.
- Administrators can manage customers, tokens, inventory and distribution.
- Duplicate active bookings are restricted.

## ✨ Features

### 👤 Customer Module
- Customer registration and login.
- Secure password hashing.
- Customer dashboard.
- Digital token generation.
- Date and time-slot booking.
- Booking history.
- Queue status tracking.
- In-app notifications.

### 🛠️ Admin Module
- Secure administrator login.
- Admin dashboard.
- Customer management.
- Token and queue management.
- Call Next functionality.
- Pause and resume queue.
- Mark missed tokens.
- Walk-in booking support.
- Inventory management.
- Ration distribution records.
- Transaction history and reports.

### 🔐 Security
- Server-side authentication.
- Password hashing using scrypt.
- Database-backed user sessions.
- Protected admin routes.
- Duplicate-token prevention.
- Backend validation.

## 🧰 Tech Stack

| Technology | Purpose |
|---|---|
| HTML5 | Structure |
| CSS3 | Styling and responsive UI |
| JavaScript | Frontend functionality |
| Node.js | Backend runtime |
| Express.js | Backend framework |
| PostgreSQL | Database |
| Drizzle ORM | Database operations |
| Supabase | PostgreSQL hosting |
| Render | Application deployment |
| Git & GitHub | Version control |

## 🏗️ System Architecture

```text
          Customer / Admin
                 |
                 v
          HTML, CSS, JS
                 |
                 v
          Express.js Server
                 |
                 v
           Drizzle ORM
                 |
                 v
          PostgreSQL DB
              (Supabase)
                 |
                 v
          Render Deployment
```

## 🗄️ Database Modules

The application uses the following PostgreSQL tables:

1. `customers` – Customer information.
2. `admins` – Administrator accounts.
3. `sessions` – Customer sessions.
4. `admin_sessions` – Admin sessions.
5. `shop_settings` – Shop configuration.
6. `slots` – Booking time slots.
7. `inventory` – Ration stock details.
8. `tokens` – Queue token records.
9. `transactions` – Distribution transactions.
10. `notifications` – Customer notifications.

## 🚀 Deployment

The application is deployed using:

- **Render** – Express.js web service.
- **Supabase** – PostgreSQL database.

Environment variables are configured through the hosting provider.

Never commit database credentials, passwords, API keys or `.env` files to GitHub.

## ⚙️ Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/Ponnarasan05/RationShaathi-Smart-Queue-Management.git
```

### 2. Navigate to the project

```bash
cd RationShaathi-Smart-Queue-Management
```

### 3. Install dependencies

```bash
bun install
```

Use the package manager and lockfile configured in the project.

### 4. Configure environment variables

Create a local `.env` file using the project's `.env.example` as a reference.

Configure the required database and application settings.

### 5. Run the application

```bash
bun run start
```

Refer to `package.json` for the exact available scripts.

## 🌱 Future Enhancements

- SMS and WhatsApp token notifications.
- QR-code-based token verification.
- Tamil voice assistant.
- Real-time queue updates.
- Advanced analytics and reports.
- Mobile application support.

## 🎯 Project Objective

To use technology to solve a real-world social problem by making ration distribution more efficient, accessible and organized.

## 👨‍💻 Developed By

**RationShaathi Project Team**

Developed as a technology-based solution for improving the public distribution system.

---

⭐ If you find this project useful, consider giving the repository a star!

**RationShaathi – Smart Queue, Better Service.**
