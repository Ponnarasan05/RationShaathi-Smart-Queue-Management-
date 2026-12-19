import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { inventory, shopSettings, slots, tokens, customers } from '../db/schema.ts';

export const SHOPS = [
  { code: 'FPS-204', name: 'FPS-204 • Green Valley, Ward 12' },
  { code: 'FPS-118', name: 'FPS-118 • Gandhi Chowk, Ward 04' },
  { code: 'FPS-309', name: 'FPS-309 • Lakeview Colony, Ward 19' },
] as const;

export const SHOP_BY_CODE = new Map<string, string>(SHOPS.map((s) => [s.code, s.name]));
export const SHOP_CODE_BY_NAME = new Map<string, string>(SHOPS.map((s) => [s.name, s.code]));

export const TOKEN_STATUSES = [
  'BOOKED',
  'CONFIRMED',
  'WAITING',
  'SERVING',
  'COMPLETED',
  'MISSED',
  'CANCELLED',
  'RESCHEDULED',
] as const;

export const ACTIVE_TOKEN_STATUSES = ['BOOKED', 'CONFIRMED', 'WAITING', 'SERVING', 'RESCHEDULED'] as const;
export const QUEUE_WAITING_STATUSES = ['BOOKED', 'CONFIRMED', 'WAITING', 'RESCHEDULED'] as const;
export const CANCELLABLE_STATUSES = ['BOOKED', 'CONFIRMED', 'WAITING', 'RESCHEDULED'] as const;
export const RESCHEDULABLE_STATUSES = ['BOOKED', 'CONFIRMED', 'WAITING', 'MISSED', 'RESCHEDULED'] as const;

export const DEFAULT_SLOT_TEMPLATES = [
  { startTime: '09:00', endTime: '10:30', label: '09:00 AM – 10:30 AM', capacity: 15 },
  { startTime: '10:30', endTime: '12:00', label: '10:30 AM – 12:00 PM', capacity: 15 },
  { startTime: '15:00', endTime: '16:30', label: '03:00 PM – 04:30 PM', capacity: 15 },
  { startTime: '16:30', endTime: '18:00', label: '04:30 PM – 06:00 PM', capacity: 15 },
];

export const DEFAULT_INVENTORY_TEMPLATES = [
  { key: 'rice', name: 'Basmati / PDS Rice', category: 'Grains', unit: 'kg', available: 420, capacity: 500, lowThreshold: 120, pricePerUnit: '3.00', quotaPerFamily: 5, cardEligibility: 'AAY, BPL, PHH', icon: '🌾' },
  { key: 'wheat', name: 'Whole Wheat', category: 'Grains', unit: 'kg', available: 290, capacity: 400, lowThreshold: 100, pricePerUnit: '2.00', quotaPerFamily: 5, cardEligibility: 'AAY, BPL, PHH', icon: '🌿' },
  { key: 'sugar', name: 'Refined Sugar', category: 'Essentials', unit: 'kg', available: 38, capacity: 150, lowThreshold: 45, pricePerUnit: '13.50', quotaPerFamily: 1, cardEligibility: 'AAY, BPL', icon: '🍬' },
  { key: 'oil', name: 'Fortified Mustard Oil', category: 'Cooking Oil', unit: 'L', available: 112, capacity: 180, lowThreshold: 40, pricePerUnit: '45.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL, PHH', icon: '🫒' },
  { key: 'dal', name: 'Toor / Arhar Dal', category: 'Pulses', unit: 'kg', available: 24, capacity: 120, lowThreshold: 35, pricePerUnit: '28.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL, PHH', icon: '🫘' },
  { key: 'salt', name: 'Iodized Salt', category: 'Essentials', unit: 'kg', available: 185, capacity: 200, lowThreshold: 40, pricePerUnit: '4.00', quotaPerFamily: 1, cardEligibility: 'All Cards', icon: '🧂' },
  { key: 'kerosene', name: 'PDS Kerosene', category: 'Fuel', unit: 'L', available: 0, capacity: 100, lowThreshold: 25, pricePerUnit: '32.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL', icon: '⛽' },
  { key: 'chana', name: 'Whole Chana (Chickpeas)', category: 'Pulses', unit: 'kg', available: 96, capacity: 140, lowThreshold: 30, pricePerUnit: '20.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL, PHH', icon: '🥣' },
];

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIsoDate(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function normalizeShopCode(input: unknown): string {
  if (typeof input !== 'string') return 'FPS-204';
  const trimmed = input.trim();
  if (SHOP_BY_CODE.has(trimmed.toUpperCase())) return trimmed.toUpperCase();
  if (SHOP_CODE_BY_NAME.has(trimmed)) return SHOP_CODE_BY_NAME.get(trimmed)!;
  const prefix = trimmed.split('•')[0]?.trim().toUpperCase();
  if (prefix && SHOP_BY_CODE.has(prefix)) return prefix;
  return '';
}

export function maskCustomerName(name: string | null | undefined): string {
  const parts = String(name || 'Citizen').trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || 'Citizen';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export function getStockStatus(available: number, lowThreshold: number): { key: string; label: string } {
  if (available <= 0) return { key: 'out', label: 'Out of Stock' };
  if (available <= lowThreshold) return { key: 'low', label: 'Low Stock' };
  return { key: 'in', label: 'In Stock' };
}

export function isCardEligible(eligibility: string, cardType: string): boolean {
  const clean = eligibility.toUpperCase();
  if (clean.includes('ALL')) return true;
  return clean.split(',').map((s) => s.trim()).includes(cardType.toUpperCase());
}

export async function ensureShopSettingsAndSeed() {
  const today = getTodayIsoDate();
  const dates = [today, addDaysIsoDate(today, 1), addDaysIsoDate(today, 2)];

  for (const shop of SHOPS) {
    await db
      .insert(shopSettings)
      .values({
        shopCode: shop.code,
        shopName: shop.name,
        queuePaused: false,
        gracePeriodMinutes: 15,
        avgServiceMinutes: 6,
        activeCounters: 2,
      })
      .onConflictDoNothing({ target: shopSettings.shopCode });
  }

  // Ensure default slots exist for today + next 2 days for each shop
  const slotValues = [];
  for (const shop of SHOPS) {
    for (const date of dates) {
      for (const tpl of DEFAULT_SLOT_TEMPLATES) {
        slotValues.push({
          code: `${shop.code}-${date}-${tpl.startTime.replace(':', '')}`,
          shopCode: shop.code,
          slotDate: date,
          startTime: tpl.startTime,
          endTime: tpl.endTime,
          label: tpl.label,
          capacity: tpl.capacity,
          booked: 0,
          isActive: true,
        });
      }
    }
  }
  await db.insert(slots).values(slotValues).onConflictDoNothing({ target: slots.code });

  // Ensure default fictional inventory exists for each shop
  const existingInv = await db.select({ sku: inventory.sku }).from(inventory).limit(1);
  if (existingInv.length === 0) {
    const invValues = [];
    for (const shop of SHOPS) {
      for (const tpl of DEFAULT_INVENTORY_TEMPLATES) {
        invValues.push({
          shopCode: shop.code,
          sku: `${shop.code}-${tpl.key.toUpperCase()}`,
          name: tpl.name,
          category: tpl.category,
          unit: tpl.unit,
          available: shop.code === 'FPS-204' ? tpl.available : Math.max(0, Math.round(tpl.available * 0.8)),
          capacity: tpl.capacity,
          lowThreshold: tpl.lowThreshold,
          pricePerUnit: tpl.pricePerUnit,
          quotaPerFamily: tpl.quotaPerFamily,
          cardEligibility: tpl.cardEligibility,
          icon: tpl.icon,
          isActive: true,
        });
      }
    }
    await db.insert(inventory).values(invValues).onConflictDoNothing({ target: inventory.sku });
  }
}

export async function ensureSlotsForDate(shopCode: string, date: string) {
  const existing = await db
    .select({ id: slots.id })
    .from(slots)
    .where(and(eq(slots.shopCode, shopCode), eq(slots.slotDate, date)))
    .limit(1);
  if (existing.length > 0) return;

  const slotValues = DEFAULT_SLOT_TEMPLATES.map((tpl) => ({
    code: `${shopCode}-${date}-${tpl.startTime.replace(':', '')}`,
    shopCode,
    slotDate: date,
    startTime: tpl.startTime,
    endTime: tpl.endTime,
    label: tpl.label,
    capacity: tpl.capacity,
    booked: 0,
    isActive: true,
  }));
  await db.insert(slots).values(slotValues).onConflictDoNothing({ target: slots.code });
}

export async function getShopSettings(shopCode: string) {
  await ensureShopSettingsAndSeed();
  const rows = await db.select().from(shopSettings).where(eq(shopSettings.shopCode, shopCode)).limit(1);
  if (rows.length > 0) return rows[0];
  return {
    shopCode,
    shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
    queuePaused: false,
    gracePeriodMinutes: 15,
    avgServiceMinutes: 6,
    activeCounters: 2,
  };
}

export async function computeQueueForShopDate(shopCode: string, date: string) {
  const settings = await getShopSettings(shopCode);
  const rows = await db
    .select({
      id: tokens.id,
      tokenNo: tokens.tokenNo,
      customerId: tokens.customerId,
      slotId: tokens.slotId,
      shopCode: tokens.shopCode,
      bookingDate: tokens.bookingDate,
      slotLabel: tokens.slotLabel,
      guestName: tokens.guestName,
      guestCard: tokens.guestCard,
      guestCardType: tokens.guestCardType,
      guestPhone: tokens.guestPhone,
      isAssisted: tokens.isAssisted,
      counter: tokens.counter,
      status: tokens.status,
      queueOrder: tokens.queueOrder,
      requestedItems: tokens.requestedItems,
      notes: tokens.notes,
      graceUntil: tokens.graceUntil,
      issuedAt: tokens.issuedAt,
      completedAt: tokens.completedAt,
      distributedAt: tokens.distributedAt,
      customerName: customers.name,
      customerCard: customers.rationCard,
      customerCardType: customers.cardType,
      customerPhone: customers.phone,
    })
    .from(tokens)
    .leftJoin(customers, eq(tokens.customerId, customers.id))
    .where(and(eq(tokens.shopCode, shopCode), eq(tokens.bookingDate, date)))
    .orderBy(asc(tokens.queueOrder), asc(tokens.id));

  const serving = rows.filter((r) => r.status === 'SERVING');
  const waiting = rows.filter((r) => (QUEUE_WAITING_STATUSES as readonly string[]).includes(r.status));
  const activeCounters = Math.max(1, Math.min(10, settings.activeCounters || 2));
  const avgMins = Math.max(2, settings.avgServiceMinutes || 6);
  const graceMins = Math.max(5, settings.gracePeriodMinutes || 15);
  const queuePaused = Boolean(settings.queuePaused);

  // Shop operating capacity: customers served per hour and effective cycle time per turn
  const stepMinutes = avgMins / activeCounters;
  const shopThroughputPerHour = Math.round((60 / avgMins) * activeCounters);

  // Estimate remaining minutes for each currently serving token using graceUntil start timestamp
  const nowMs = Date.now();
  const servingRemainingList = serving.map((s) => {
    if (s.graceUntil) {
      const graceMs = new Date(s.graceUntil).getTime();
      const startedMs = graceMs - graceMins * 60 * 1000;
      const elapsedMins = Math.max(0, (nowMs - startedMs) / 60000);
      return Math.max(1, Math.min(avgMins, avgMins - elapsedMins));
    }
    return avgMins;
  });

  // Compute remaining service load across active counters before the head of the waiting line
  let headWaitMinutes = 0;
  if (serving.length > 0) {
    if (serving.length >= activeCounters) {
      // All counters are occupied: first waiting customer waits for the earliest active counter to free up
      headWaitMinutes = Math.max(1, Math.min(...servingRemainingList));
    } else {
      // At least one counter is idle while another serves: allow realistic check-in/call buffer
      const avgActiveRem = servingRemainingList.reduce((a, b) => a + b, 0) / servingRemainingList.length;
      headWaitMinutes = Math.max(1, Math.round(Math.min(stepMinutes, avgActiveRem * 0.5)));
    }
  } else {
    // Counters idle and waiting to start: short call/check-in lead time for position #1
    headWaitMinutes = Math.max(1, Math.round(stepMinutes));
  }

  const posMap = new Map<
    number,
    { position: number; customersAhead: number; estWaitMinutes: number; waitStatus: string }
  >();
  serving.forEach((t) => {
    posMap.set(t.id, { position: 0, customersAhead: 0, estWaitMinutes: 0, waitStatus: queuePaused ? 'PAUSED' : 'SERVING' });
  });

  waiting.forEach((t, idx) => {
    const position = idx + 1;
    const customersAhead = idx + serving.length;
    // Scale wait time smoothly by effective counter cycle time so consecutive positions advance realistically
    const rawWait = headWaitMinutes + idx * stepMinutes;
    const estWaitMinutes = Math.max(1, Math.round(rawWait));
    posMap.set(t.id, {
      position,
      customersAhead,
      estWaitMinutes,
      waitStatus: queuePaused ? 'PAUSED' : 'ESTIMATED',
    });
  });

  const enriched = rows.map((r) => {
    const pos = posMap.get(r.id) || {
      position: null,
      customersAhead: null,
      estWaitMinutes: null,
      waitStatus: r.status,
    };
    return {
      ...r,
      displayName: r.customerName || r.guestName || 'Walk-In Citizen',
      displayCard: r.customerCard || r.guestCard || '—',
      displayCardType: r.customerCardType || r.guestCardType || 'PHH',
      displayPhone: r.customerPhone || r.guestPhone || '—',
      queuePosition: pos.position,
      customersAhead: pos.customersAhead,
      estWaitMinutes: pos.estWaitMinutes,
      waitStatus: pos.waitStatus,
    };
  });

  return {
    settings: {
      ...settings,
      shopThroughputPerHour,
      effectiveStepMinutes: Number(stepMinutes.toFixed(1)),
    },
    tokens: enriched,
    serving: enriched.filter((t) => t.status === 'SERVING'),
    waitingCount: waiting.length,
    completedCount: enriched.filter((t) => t.status === 'COMPLETED').length,
    missedCount: enriched.filter((t) => t.status === 'MISSED').length,
    cancelledCount: enriched.filter((t) => t.status === 'CANCELLED').length,
  };
}

export async function generateUniqueTokenNumber(tx: any, shopCode: string, date: string): Promise<string> {
  const shortShop = shopCode.replace(/[^0-9]/g, '').slice(-3) || '204';
  const shortDate = date.replace(/-/g, '').slice(4); // MMDD
  const prefix = `RS-${shortShop}-${shortDate}-`;
  const existing = await tx
    .select({ tokenNo: tokens.tokenNo })
    .from(tokens)
    .where(and(eq(tokens.shopCode, shopCode), eq(tokens.bookingDate, date)));

  let maxSeq = 100;
  for (const row of existing) {
    const parts = String(row.tokenNo).split('-');
    const num = Number(parts[parts.length - 1]);
    if (Number.isInteger(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}${maxSeq + 1}`;
}

export function formatSlotTimeToLabel(startTime: string, endTime: string): string {
  const fmt = (hhmm: string) => {
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
  };
  return `${fmt(startTime)} – ${fmt(endTime)}`;
}

export function isActiveStatus(status: string): boolean {
  return (ACTIVE_TOKEN_STATUSES as readonly string[]).includes(status);
}

export function isInArrayStatuses(statuses: readonly string[]) {
  return inArray(tokens.status, [...statuses]);
}
