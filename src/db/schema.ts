import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  name: varchar('name', { length: 120 }).notNull(),
  rationCard: varchar('ration_card', { length: 32 }).notNull().unique(),
  cardType: varchar('card_type', { length: 10 }).notNull(),
  phone: varchar('phone', { length: 15 }).notNull().unique(),
  members: integer('members').notNull().default(1),
  shop: varchar('shop', { length: 150 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 20 }).notNull().default('customer'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const admins = pgTable('admins', {
  id: serial('id').primaryKey(),
  adminId: varchar('admin_id', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 120 }).notNull(),
  shop: varchar('shop', { length: 150 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 20 }).notNull().default('admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id')
    .references(() => customers.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminSessions = pgTable('admin_sessions', {
  id: serial('id').primaryKey(),
  adminId: integer('admin_id')
    .references(() => admins.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shopSettings = pgTable('shop_settings', {
  id: serial('id').primaryKey(),
  shopCode: varchar('shop_code', { length: 32 }).notNull().unique(),
  shopName: varchar('shop_name', { length: 150 }).notNull(),
  queuePaused: boolean('queue_paused').notNull().default(false),
  gracePeriodMinutes: integer('grace_period_minutes').notNull().default(15),
  avgServiceMinutes: integer('avg_service_minutes').notNull().default(6),
  activeCounters: integer('active_counters').notNull().default(2),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const slots = pgTable(
  'slots',
  {
    id: serial('id').primaryKey(),
    code: varchar('code', { length: 64 }).notNull().unique(),
    shopCode: varchar('shop_code', { length: 32 }).notNull().default('FPS-204'),
    slotDate: varchar('slot_date', { length: 10 }).notNull().default('2026-12-19'),
    startTime: varchar('start_time', { length: 10 }).notNull().default('09:00'),
    endTime: varchar('end_time', { length: 10 }).notNull().default('10:30'),
    label: varchar('label', { length: 80 }).notNull(),
    capacity: integer('capacity').notNull().default(15),
    booked: integer('booked').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('slots_shop_date_start_idx').on(table.shopCode, table.slotDate, table.startTime),
  ]
);

export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    shopCode: varchar('shop_code', { length: 32 }).notNull().default('FPS-204'),
    sku: varchar('sku', { length: 64 }).notNull().unique(),
    name: varchar('name', { length: 120 }).notNull(),
    category: varchar('category', { length: 60 }).notNull(),
    unit: varchar('unit', { length: 16 }).notNull(),
    available: integer('available').notNull().default(0),
    capacity: integer('capacity').notNull().default(100),
    lowThreshold: integer('low_threshold').notNull().default(20),
    pricePerUnit: numeric('price_per_unit', { precision: 10, scale: 2 }).notNull().default('0'),
    quotaPerFamily: integer('quota_per_family').notNull().default(1),
    cardEligibility: varchar('card_eligibility', { length: 80 }).notNull(),
    icon: varchar('icon', { length: 16 }).notNull().default('📦'),
    isActive: boolean('is_active').notNull().default(true),
    restockedAt: timestamp('restocked_at').defaultNow().notNull(),
  },
  (table) => [index('inventory_shop_code_idx').on(table.shopCode)]
);

export const tokens = pgTable(
  'tokens',
  {
    id: serial('id').primaryKey(),
    tokenNo: varchar('token_no', { length: 32 }).notNull().unique(),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    slotId: integer('slot_id')
      .references(() => slots.id)
      .notNull(),
    shopCode: varchar('shop_code', { length: 32 }).notNull().default('FPS-204'),
    bookingDate: varchar('booking_date', { length: 10 }).notNull().default('2026-12-19'),
    slotLabel: varchar('slot_label', { length: 80 }).notNull().default(''),
    guestName: varchar('guest_name', { length: 120 }),
    guestCard: varchar('guest_card', { length: 32 }),
    guestCardType: varchar('guest_card_type', { length: 10 }),
    guestPhone: varchar('guest_phone', { length: 15 }),
    isAssisted: boolean('is_assisted').notNull().default(false),
    counter: varchar('counter', { length: 32 }).notNull().default('Counter 1'),
    status: varchar('status', { length: 20 }).notNull().default('CONFIRMED'),
    queueOrder: integer('queue_order').notNull().default(0),
    requestedItems: jsonb('requested_items')
      .$type<Array<{ inventoryId: number; name: string; qty: number; unit: string; unitPrice: number }>>()
      .notNull()
      .default([]),
    notes: text('notes'),
    graceUntil: timestamp('grace_until'),
    issuedAt: timestamp('issued_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
    distributedAt: timestamp('distributed_at'),
  },
  (table) => [
    index('tokens_shop_date_status_idx').on(table.shopCode, table.bookingDate, table.status),
    uniqueIndex('tokens_active_customer_date_idx')
      .on(table.customerId, table.bookingDate)
      .where(sql`${table.customerId} IS NOT NULL AND ${table.status} IN ('BOOKED','CONFIRMED','WAITING','SERVING','RESCHEDULED')`),
    // Enforces 1 non-cancelled token per customer per shop per booking_date (existing cycle key).
    // Preserves legacy pre-existing rows (id <= 17) without deleting customer history;
    // backend advisory lock also blocks duplicates referencing legacy rows.
    uniqueIndex('tokens_customer_shop_date_unique_idx')
      .on(table.customerId, table.shopCode, table.bookingDate)
      .where(sql`${table.customerId} IS NOT NULL AND ${table.status} <> 'CANCELLED' AND ${table.id} > 17`),
  ]
);

export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    tokenId: integer('token_id')
      .references(() => tokens.id)
      .notNull(),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    inventoryId: integer('inventory_id')
      .references(() => inventory.id)
      .notNull(),
    distributedByAdminId: integer('distributed_by_admin_id').references(() => admins.id, {
      onDelete: 'set null',
    }),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 10, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('transactions_token_idx').on(table.tokenId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    customerId: integer('customer_id')
      .references(() => customers.id, { onDelete: 'cascade' })
      .notNull(),
    tokenId: integer('token_id').references(() => tokens.id, { onDelete: 'set null' }),
    type: varchar('type', { length: 32 }).notNull().default('INFO'),
    title: varchar('title', { length: 120 }).notNull().default('RationShaathi Update'),
    message: text('message').notNull(),
    channel: varchar('channel', { length: 20 }).notNull().default('in_app'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_customer_idx').on(table.customerId)]
);

export const customersRelations = relations(customers, ({ many }) => ({
  sessions: many(sessions),
  tokens: many(tokens),
  notifications: many(notifications),
}));

export const adminsRelations = relations(admins, ({ many }) => ({
  sessions: many(adminSessions),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  customer: one(customers, {
    fields: [sessions.customerId],
    references: [customers.id],
  }),
}));

export const adminSessionsRelations = relations(adminSessions, ({ one }) => ({
  admin: one(admins, {
    fields: [adminSessions.adminId],
    references: [admins.id],
  }),
}));

export const slotsRelations = relations(slots, ({ many }) => ({
  tokens: many(tokens),
}));

export const inventoryRelations = relations(inventory, ({ many }) => ({
  transactions: many(transactions),
}));

export const tokensRelations = relations(tokens, ({ one, many }) => ({
  customer: one(customers, {
    fields: [tokens.customerId],
    references: [customers.id],
  }),
  slot: one(slots, {
    fields: [tokens.slotId],
    references: [slots.id],
  }),
  transactions: many(transactions),
  notifications: many(notifications),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  token: one(tokens, {
    fields: [transactions.tokenId],
    references: [tokens.id],
  }),
  item: one(inventory, {
    fields: [transactions.inventoryId],
    references: [inventory.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  customer: one(customers, {
    fields: [notifications.customerId],
    references: [customers.id],
  }),
  token: one(tokens, {
    fields: [notifications.tokenId],
    references: [tokens.id],
  }),
}));
