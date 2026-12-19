import crypto from 'node:crypto';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');

type Row = Record<string, any>;

interface TableMeta {
  sqlName: string;
  pk: string;
  uniqueCols: string[];
  snakeToCamel: Record<string, string>;
  camelToSnake: Record<string, string>;
  defaults: (id: number) => Row;
}

const TABLE_SCHEMAS: Record<string, TableMeta> = {
  customers: {
    sqlName: 'customers',
    pk: 'id',
    uniqueCols: ['rationCard', 'phone', 'uid'],
    snakeToCamel: {
      id: 'id',
      uid: 'uid',
      name: 'name',
      ration_card: 'rationCard',
      card_type: 'cardType',
      phone: 'phone',
      members: 'members',
      shop: 'shop',
      password_hash: 'passwordHash',
      role: 'role',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      uid: 'uid',
      name: 'name',
      rationCard: 'ration_card',
      cardType: 'card_type',
      phone: 'phone',
      members: 'members',
      shop: 'shop',
      passwordHash: 'password_hash',
      role: 'role',
      createdAt: 'created_at',
    },
    defaults: (id) => ({
      id,
      uid: null,
      members: 1,
      role: 'customer',
      createdAt: new Date(),
    }),
  },
  admins: {
    sqlName: 'admins',
    pk: 'id',
    uniqueCols: ['adminId'],
    snakeToCamel: {
      id: 'id',
      admin_id: 'adminId',
      name: 'name',
      shop: 'shop',
      password_hash: 'passwordHash',
      role: 'role',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      adminId: 'admin_id',
      name: 'name',
      shop: 'shop',
      passwordHash: 'password_hash',
      role: 'role',
      createdAt: 'created_at',
    },
    defaults: (id) => ({
      id,
      role: 'admin',
      createdAt: new Date(),
    }),
  },
  sessions: {
    sqlName: 'sessions',
    pk: 'id',
    uniqueCols: ['tokenHash'],
    snakeToCamel: {
      id: 'id',
      customer_id: 'customerId',
      token_hash: 'tokenHash',
      expires_at: 'expiresAt',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      customerId: 'customer_id',
      tokenHash: 'token_hash',
      expiresAt: 'expires_at',
      createdAt: 'created_at',
    },
    defaults: (id) => ({ id, createdAt: new Date() }),
  },
  admin_sessions: {
    sqlName: 'admin_sessions',
    pk: 'id',
    uniqueCols: ['tokenHash'],
    snakeToCamel: {
      id: 'id',
      admin_id: 'adminId',
      token_hash: 'tokenHash',
      expires_at: 'expiresAt',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      adminId: 'admin_id',
      tokenHash: 'token_hash',
      expiresAt: 'expires_at',
      createdAt: 'created_at',
    },
    defaults: (id) => ({ id, createdAt: new Date() }),
  },
  shop_settings: {
    sqlName: 'shop_settings',
    pk: 'id',
    uniqueCols: ['shopCode'],
    snakeToCamel: {
      id: 'id',
      shop_code: 'shopCode',
      shop_name: 'shopName',
      queue_paused: 'queuePaused',
      grace_period_minutes: 'gracePeriodMinutes',
      avg_service_minutes: 'avgServiceMinutes',
      active_counters: 'activeCounters',
      updated_at: 'updatedAt',
    },
    camelToSnake: {
      id: 'id',
      shopCode: 'shop_code',
      shopName: 'shop_name',
      queuePaused: 'queue_paused',
      gracePeriodMinutes: 'grace_period_minutes',
      avgServiceMinutes: 'avg_service_minutes',
      activeCounters: 'active_counters',
      updatedAt: 'updated_at',
    },
    defaults: (id) => ({
      id,
      queuePaused: false,
      gracePeriodMinutes: 15,
      avgServiceMinutes: 6,
      activeCounters: 2,
      updatedAt: new Date(),
    }),
  },
  slots: {
    sqlName: 'slots',
    pk: 'id',
    uniqueCols: ['code'],
    snakeToCamel: {
      id: 'id',
      code: 'code',
      shop_code: 'shopCode',
      slot_date: 'slotDate',
      start_time: 'startTime',
      end_time: 'endTime',
      label: 'label',
      capacity: 'capacity',
      booked: 'booked',
      is_active: 'isActive',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      code: 'code',
      shopCode: 'shop_code',
      slotDate: 'slot_date',
      startTime: 'start_time',
      endTime: 'end_time',
      label: 'label',
      capacity: 'capacity',
      booked: 'booked',
      isActive: 'is_active',
      createdAt: 'created_at',
    },
    defaults: (id) => ({
      id,
      shopCode: 'FPS-204',
      capacity: 15,
      booked: 0,
      isActive: true,
      createdAt: new Date(),
    }),
  },
  inventory: {
    sqlName: 'inventory',
    pk: 'id',
    uniqueCols: ['sku'],
    snakeToCamel: {
      id: 'id',
      shop_code: 'shopCode',
      sku: 'sku',
      name: 'name',
      category: 'category',
      unit: 'unit',
      available: 'available',
      capacity: 'capacity',
      low_threshold: 'lowThreshold',
      price_per_unit: 'pricePerUnit',
      quota_per_family: 'quotaPerFamily',
      card_eligibility: 'cardEligibility',
      icon: 'icon',
      is_active: 'isActive',
      restocked_at: 'restockedAt',
    },
    camelToSnake: {
      id: 'id',
      shopCode: 'shop_code',
      sku: 'sku',
      name: 'name',
      category: 'category',
      unit: 'unit',
      available: 'available',
      capacity: 'capacity',
      lowThreshold: 'low_threshold',
      pricePerUnit: 'price_per_unit',
      quotaPerFamily: 'quota_per_family',
      cardEligibility: 'card_eligibility',
      icon: 'icon',
      isActive: 'is_active',
      restockedAt: 'restocked_at',
    },
    defaults: (id) => ({
      id,
      shopCode: 'FPS-204',
      available: 0,
      capacity: 100,
      lowThreshold: 20,
      pricePerUnit: '0',
      quotaPerFamily: 1,
      icon: '📦',
      isActive: true,
      restockedAt: new Date(),
    }),
  },
  tokens: {
    sqlName: 'tokens',
    pk: 'id',
    uniqueCols: ['tokenNo'],
    snakeToCamel: {
      id: 'id',
      token_no: 'tokenNo',
      customer_id: 'customerId',
      slot_id: 'slotId',
      shop_code: 'shopCode',
      booking_date: 'bookingDate',
      slot_label: 'slotLabel',
      guest_name: 'guestName',
      guest_card: 'guestCard',
      guest_card_type: 'guestCardType',
      guest_phone: 'guestPhone',
      is_assisted: 'isAssisted',
      counter: 'counter',
      status: 'status',
      queue_order: 'queueOrder',
      requested_items: 'requestedItems',
      notes: 'notes',
      grace_until: 'graceUntil',
      issued_at: 'issuedAt',
      completed_at: 'completedAt',
      distributed_at: 'distributedAt',
    },
    camelToSnake: {
      id: 'id',
      tokenNo: 'token_no',
      customerId: 'customer_id',
      slotId: 'slot_id',
      shopCode: 'shop_code',
      bookingDate: 'booking_date',
      slotLabel: 'slot_label',
      guestName: 'guest_name',
      guestCard: 'guest_card',
      guestCardType: 'guest_card_type',
      guestPhone: 'guest_phone',
      isAssisted: 'is_assisted',
      counter: 'counter',
      status: 'status',
      queueOrder: 'queue_order',
      requestedItems: 'requested_items',
      notes: 'notes',
      graceUntil: 'grace_until',
      issuedAt: 'issued_at',
      completedAt: 'completed_at',
      distributedAt: 'distributed_at',
    },
    defaults: (id) => ({
      id,
      customerId: null,
      slotLabel: '',
      guestName: null,
      guestCard: null,
      guestCardType: null,
      guestPhone: null,
      isAssisted: false,
      counter: 'Counter 1',
      status: 'CONFIRMED',
      queueOrder: 0,
      requestedItems: [],
      notes: null,
      graceUntil: null,
      issuedAt: new Date(),
      completedAt: null,
      distributedAt: null,
    }),
  },
  transactions: {
    sqlName: 'transactions',
    pk: 'id',
    uniqueCols: [],
    snakeToCamel: {
      id: 'id',
      token_id: 'tokenId',
      customer_id: 'customerId',
      inventory_id: 'inventoryId',
      distributed_by_admin_id: 'distributedByAdminId',
      quantity: 'quantity',
      unit_price: 'unitPrice',
      total_amount: 'totalAmount',
      notes: 'notes',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      tokenId: 'token_id',
      customerId: 'customer_id',
      inventoryId: 'inventory_id',
      distributedByAdminId: 'distributed_by_admin_id',
      quantity: 'quantity',
      unitPrice: 'unit_price',
      totalAmount: 'total_amount',
      notes: 'notes',
      createdAt: 'created_at',
    },
    defaults: (id) => ({
      id,
      customerId: null,
      distributedByAdminId: null,
      unitPrice: '0',
      totalAmount: '0',
      notes: null,
      createdAt: new Date(),
    }),
  },
  notifications: {
    sqlName: 'notifications',
    pk: 'id',
    uniqueCols: [],
    snakeToCamel: {
      id: 'id',
      customer_id: 'customerId',
      token_id: 'tokenId',
      type: 'type',
      title: 'title',
      message: 'message',
      channel: 'channel',
      is_read: 'isRead',
      created_at: 'createdAt',
    },
    camelToSnake: {
      id: 'id',
      customerId: 'customer_id',
      tokenId: 'token_id',
      type: 'type',
      title: 'title',
      message: 'message',
      channel: 'channel',
      isRead: 'is_read',
      createdAt: 'created_at',
    },
    defaults: (id) => ({
      id,
      tokenId: null,
      type: 'INFO',
      title: 'RationShaathi Update',
      channel: 'in_app',
      isRead: false,
      createdAt: new Date(),
    }),
  },
};

function getTableName(tableObj: any): string {
  if (!tableObj) return '';
  if (typeof tableObj === 'string') return tableObj;
  return tableObj[DRIZZLE_NAME] || '';
}

function getColumnRef(chunk: any): { table: string; col: string } | null {
  if (!chunk || typeof chunk !== 'object') return null;
  if (chunk.table && typeof chunk.name === 'string' && chunk.columnType) {
    const tableName = getTableName(chunk.table);
    return { table: tableName, col: chunk.name };
  }
  return null;
}

function isSqlObj(val: any): boolean {
  return Boolean(val && typeof val === 'object' && Array.isArray(val.queryChunks));
}

function toSnakeRow(tableName: string, row: Row | null | undefined): Row | null {
  if (!row) return null;
  const meta = TABLE_SCHEMAS[tableName];
  if (!meta) return { ...row };
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    out[meta.camelToSnake[k] || k] = v;
  }
  return out;
}

type FlatToken =
  | { kind: 'text'; text: string }
  | { kind: 'col'; table: string; col: string }
  | { kind: 'param'; value: any };

function flattenSqlChunks(input: any, out: FlatToken[] = []): FlatToken[] {
  if (!input) return out;
  if (Array.isArray(input)) {
    const isParamArray = input.length > 0 && input.every((item) => item?.constructor?.name === 'Param');
    if (isParamArray) {
      out.push({ kind: 'param', value: input.map((item) => item.value) });
      return out;
    }
    for (const item of input) flattenSqlChunks(item, out);
    return out;
  }
  if (isSqlObj(input)) {
    for (const chunk of input.queryChunks) flattenSqlChunks(chunk, out);
    return out;
  }
  const colRef = getColumnRef(input);
  if (colRef) {
    out.push({ kind: 'col', table: colRef.table, col: colRef.col });
    return out;
  }
  const ctor = input?.constructor?.name;
  if (ctor === 'StringChunk') {
    const text = Array.isArray(input.value) ? input.value.join('') : String(input.value ?? '');
    if (text) out.push({ kind: 'text', text });
    return out;
  }
  if (ctor === 'Param') {
    out.push({ kind: 'param', value: input.value });
    return out;
  }
  if (typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean') {
    out.push({ kind: 'param', value: input });
    return out;
  }
  if (input?.value !== undefined) {
    out.push({ kind: 'param', value: input.value });
  }
  return out;
}

function getValueFromJoined(joined: Record<string, Row | null>, col: { table: string; col: string }): any {
  const row = joined[col.table];
  if (!row) return undefined;
  const meta = TABLE_SCHEMAS[col.table];
  const key = meta?.snakeToCamel[col.col] || col.col;
  return row[key];
}

function sqlLikeMatch(val: any, pattern: string): boolean {
  const s = String(val ?? '');
  const escaped = String(pattern ?? '')
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  return new RegExp(`^${escaped}$`, 'i').test(s);
}

function evaluateWhere(sqlExpr: any, joined: Record<string, Row | null>): boolean {
  if (!sqlExpr) return true;
  const tokens = flattenSqlChunks(sqlExpr);
  const fullText = tokens
    .map((t) => (t.kind === 'text' ? t.text : t.kind === 'col' ? `COL` : 'PARAM'))
    .join('');
  if (!fullText.trim()) return true;

  // Recursive evaluator using a token stream with parentheses, and, or
  let pos = 0;

  function skipEmpty() {
    while (pos < tokens.length && tokens[pos].kind === 'text' && tokens[pos].text.trim() === '') {
      pos++;
    }
  }

  function peekUpper(): string {
    skipEmpty();
    if (pos >= tokens.length) return '';
    const t = tokens[pos];
    return t.kind === 'text' ? t.text.trim().toUpperCase() : '';
  }

  // Build normalized array splitting StringChunks into whitespace/paren/operator tokens
  type ParseTok =
    | { kind: 'kw'; text: string }
    | { kind: 'col'; table: string; col: string }
    | { kind: 'param'; value: any };

  const ptoks: ParseTok[] = [];
  for (const t of tokens) {
    if (t.kind !== 'text') {
      ptoks.push(t);
    } else {
      const parts = t.text.match(/\(|\)|<>|!=|<=|>=|=|<|>|,|[^\s(),<>=!]+/g) || [];
      for (const p of parts) {
        ptoks.push({ kind: 'kw', text: p });
      }
    }
  }

  let idx = 0;

  function parseOr(): boolean {
    let left = parseAnd();
    while (idx < ptoks.length) {
      const cur = ptoks[idx];
      if (cur.kind === 'kw' && cur.text.toUpperCase() === 'OR') {
        idx++;
        const right = parseAnd();
        left = left || right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseAnd(): boolean {
    let left = parsePrimary();
    while (idx < ptoks.length) {
      const cur = ptoks[idx];
      if (cur.kind === 'kw' && cur.text.toUpperCase() === 'AND') {
        idx++;
        const right = parsePrimary();
        left = left && right;
      } else {
        break;
      }
    }
    return left;
  }

  function readVal(): any {
    const t = ptoks[idx++];
    if (!t) return undefined;
    if (t.kind === 'col') return getValueFromJoined(joined, t);
    if (t.kind === 'param') return t.value;
    if (t.kind === 'kw') {
      if (t.text.toUpperCase() === 'NULL') return null;
      if (t.text.toUpperCase() === 'TRUE') return true;
      if (t.text.toUpperCase() === 'FALSE') return false;
      if (/^'.*'$/.test(t.text)) return t.text.slice(1, -1);
      if (/^-?\d+(\.\d+)?$/.test(t.text)) return Number(t.text);
      return t.text;
    }
    return undefined;
  }

  function parsePrimary(): boolean {
    if (idx >= ptoks.length) return true;
    const cur = ptoks[idx];
    if (cur.kind === 'kw' && cur.text === '(') {
      idx++;
      const res = parseOr();
      if (idx < ptoks.length && ptoks[idx].kind === 'kw' && ptoks[idx].text === ')') {
        idx++;
      }
      return res;
    }

    const leftVal = readVal();
    const opTok = ptoks[idx++];
    if (!opTok || opTok.kind !== 'kw') {
      return Boolean(leftVal);
    }
    const op = opTok.text.toUpperCase();

    if (op === '=') {
      const rightVal = readVal();
      if (leftVal === null || leftVal === undefined) return false;
      return leftVal == rightVal;
    }
    if (op === '<>' || op === '!=') {
      const rightVal = readVal();
      return leftVal != rightVal;
    }
    if (op === '<') {
      return leftVal < readVal();
    }
    if (op === '>') {
      return leftVal > readVal();
    }
    if (op === '<=') {
      return leftVal <= readVal();
    }
    if (op === '>=') {
      return leftVal >= readVal();
    }
    if (op === 'ILIKE' || op === 'LIKE') {
      const pat = readVal();
      return sqlLikeMatch(leftVal, String(pat ?? ''));
    }
    if (op === 'IS') {
      const next = ptoks[idx++];
      if (next && next.kind === 'kw' && next.text.toUpperCase() === 'NOT') {
        idx++; // NULL
        return leftVal !== null && leftVal !== undefined;
      }
      return leftVal === null || leftVal === undefined;
    }
    if (op === 'IN') {
      const vals: any[] = [];
      if (idx < ptoks.length && ptoks[idx].kind === 'kw' && ptoks[idx].text === '(') {
        idx++;
        while (idx < ptoks.length) {
          const item = ptoks[idx];
          if (item.kind === 'kw' && item.text === ')') {
            idx++;
            break;
          }
          if (item.kind === 'kw' && item.text === ',') {
            idx++;
            continue;
          }
          const v = readVal();
          if (Array.isArray(v)) vals.push(...v);
          else vals.push(v);
        }
      } else {
        const v = readVal();
        if (Array.isArray(v)) vals.push(...v);
        else vals.push(v);
      }
      return vals.includes(leftVal);
    }
    return true;
  }

  return parseOr();
}

function projectRow(projection: Record<string, any> | undefined, joined: Record<string, Row | null>, baseTable: string): Row {
  if (!projection) {
    return joined[baseTable] ? { ...joined[baseTable] } : {};
  }
  const out: Row = {};
  for (const [key, expr] of Object.entries(projection)) {
    const colRef = getColumnRef(expr);
    if (colRef) {
      out[key] = getValueFromJoined(joined, colRef);
    } else if (isSqlObj(expr)) {
      const text = flattenSqlChunks(expr)
        .filter((t): t is { kind: 'text'; text: string } => t.kind === 'text')
        .map((t) => t.text)
        .join('')
        .trim()
        .toLowerCase();
      if (text.includes('count(')) {
        out[key] = 0; // handled at aggregation stage
      } else {
        out[key] = null;
      }
    } else if (expr && typeof expr === 'object' && !Array.isArray(expr)) {
      out[key] = projectRow(expr, joined, baseTable);
    } else {
      out[key] = expr;
    }
  }
  return out;
}

function compareValues(a: any, b: any): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (a instanceof Date || b instanceof Date) {
    return new Date(a).getTime() - new Date(b).getTime();
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  return String(a).localeCompare(String(b));
}

function makePgUniqueError(msg: string) {
  const err: any = new Error(msg);
  err.code = '23505';
  return err;
}

function createSeededPasswordHash(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addDaysIso(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function createMockStore() {
  const tables: Record<string, Row[]> = {};
  const seq: Record<string, number> = {};
  for (const name of Object.keys(TABLE_SCHEMAS)) {
    tables[name] = [];
    seq[name] = 1;
  }

  function insertOne(tableName: string, rawValues: Row, ignoreConflict = false): Row | null {
    const meta = TABLE_SCHEMAS[tableName];
    if (!meta) return { ...rawValues };
    const id = seq[tableName]++;
    const row: Row = { ...meta.defaults(id), ...rawValues };
    if (!rawValues.id) row.id = id;
    else if (rawValues.id >= seq[tableName]) seq[tableName] = rawValues.id + 1;

    // Unique column checks
    for (const col of meta.uniqueCols) {
      if (row[col] === null || row[col] === undefined) continue;
      if (tables[tableName].some((r) => r[col] === row[col])) {
        if (ignoreConflict) return null;
        throw makePgUniqueError(`duplicate key value violates unique constraint on ${tableName}.${col}`);
      }
    }

    // Compound unique checks matching schema.ts
    if (tableName === 'slots') {
      if (
        tables.slots.some(
          (s) => s.shopCode === row.shopCode && s.slotDate === row.slotDate && s.startTime === row.startTime
        )
      ) {
        if (ignoreConflict) return null;
        throw makePgUniqueError('duplicate key value violates unique constraint slots_shop_date_start_idx');
      }
    }
    if (tableName === 'tokens' && row.customerId !== null) {
      const activeStatuses = ['BOOKED', 'CONFIRMED', 'WAITING', 'SERVING', 'RESCHEDULED'];
      if (
        activeStatuses.includes(row.status) &&
        tables.tokens.some(
          (t) =>
            t.customerId === row.customerId &&
            t.bookingDate === row.bookingDate &&
            activeStatuses.includes(t.status)
        )
      ) {
        if (ignoreConflict) return null;
        throw makePgUniqueError('duplicate key value violates unique constraint tokens_active_customer_date_idx');
      }
      if (
        row.status !== 'CANCELLED' &&
        tables.tokens.some(
          (t) =>
            t.customerId === row.customerId &&
            t.shopCode === row.shopCode &&
            t.bookingDate === row.bookingDate &&
            t.status !== 'CANCELLED'
        )
      ) {
        if (ignoreConflict) return null;
        throw makePgUniqueError('duplicate key value violates unique constraint tokens_customer_shop_date_unique_idx');
      }
    }

    tables[tableName].push(row);
    return { ...row };
  }

  // Seed default shops, slots, inventory, demo customer & live queue sample data
  const shops = [
    { code: 'FPS-204', name: 'FPS-204 • Green Valley, Ward 12' },
    { code: 'FPS-118', name: 'FPS-118 • Gandhi Chowk, Ward 04' },
    { code: 'FPS-309', name: 'FPS-309 • Lakeview Colony, Ward 19' },
  ];
  const slotTemplates = [
    { startTime: '09:00', endTime: '10:30', label: '09:00 AM – 10:30 AM', capacity: 15 },
    { startTime: '10:30', endTime: '12:00', label: '10:30 AM – 12:00 PM', capacity: 15 },
    { startTime: '15:00', endTime: '16:30', label: '03:00 PM – 04:30 PM', capacity: 15 },
    { startTime: '16:30', endTime: '18:00', label: '04:30 PM – 06:00 PM', capacity: 15 },
  ];
  const invTemplates = [
    { key: 'rice', name: 'Basmati / PDS Rice', category: 'Grains', unit: 'kg', available: 420, capacity: 500, lowThreshold: 120, pricePerUnit: '3.00', quotaPerFamily: 5, cardEligibility: 'AAY, BPL, PHH', icon: '🌾' },
    { key: 'wheat', name: 'Whole Wheat', category: 'Grains', unit: 'kg', available: 290, capacity: 400, lowThreshold: 100, pricePerUnit: '2.00', quotaPerFamily: 5, cardEligibility: 'AAY, BPL, PHH', icon: '🌿' },
    { key: 'sugar', name: 'Refined Sugar', category: 'Essentials', unit: 'kg', available: 38, capacity: 150, lowThreshold: 45, pricePerUnit: '13.50', quotaPerFamily: 1, cardEligibility: 'AAY, BPL', icon: '🍬' },
    { key: 'oil', name: 'Fortified Mustard Oil', category: 'Cooking Oil', unit: 'L', available: 112, capacity: 180, lowThreshold: 40, pricePerUnit: '45.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL, PHH', icon: '🫒' },
    { key: 'dal', name: 'Toor / Arhar Dal', category: 'Pulses', unit: 'kg', available: 24, capacity: 120, lowThreshold: 35, pricePerUnit: '28.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL, PHH', icon: '🫘' },
    { key: 'salt', name: 'Iodized Salt', category: 'Essentials', unit: 'kg', available: 185, capacity: 200, lowThreshold: 40, pricePerUnit: '4.00', quotaPerFamily: 1, cardEligibility: 'All Cards', icon: '🧂' },
    { key: 'kerosene', name: 'PDS Kerosene', category: 'Fuel', unit: 'L', available: 0, capacity: 100, lowThreshold: 25, pricePerUnit: '32.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL', icon: '⛽' },
    { key: 'chana', name: 'Whole Chana (Chickpeas)', category: 'Pulses', unit: 'kg', available: 96, capacity: 140, lowThreshold: 30, pricePerUnit: '20.00', quotaPerFamily: 2, cardEligibility: 'AAY, BPL, PHH', icon: '🥣' },
  ];

  const today = getTodayIso();
  const dates = [today, addDaysIso(today, 1), addDaysIso(today, 2)];

  for (const shop of shops) {
    insertOne('shop_settings', {
      shopCode: shop.code,
      shopName: shop.name,
      queuePaused: false,
      gracePeriodMinutes: 15,
      avgServiceMinutes: 6,
      activeCounters: 2,
    });
    for (const date of dates) {
      for (const tpl of slotTemplates) {
        insertOne('slots', {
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
    for (const tpl of invTemplates) {
      insertOne('inventory', {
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

  // Demo customer matching js/auth.js fillDemoCustomer helper
  const demoCustomer = insertOne('customers', {
    name: 'Aarav Sharma',
    rationCard: 'MH-204-8821',
    cardType: 'BPL',
    phone: '9876543210',
    members: 4,
    shop: shops[0].name,
    passwordHash: createSeededPasswordHash('password123'),
    role: 'customer',
  });

  // Sample today queue for FPS-204 so the home snapshot and live queue board look active immediately
  const fps204MorningSlot = tables.slots.find(
    (s) => s.shopCode === 'FPS-204' && s.slotDate === today && s.startTime === '09:00'
  );
  const fps204LateSlot = tables.slots.find(
    (s) => s.shopCode === 'FPS-204' && s.slotDate === today && s.startTime === '10:30'
  );
  const shortDate = today.replace(/-/g, '').slice(4);
  if (fps204MorningSlot && fps204LateSlot) {
    const sampleQueue: Array<{
      seq: number;
      name: string;
      card: string;
      cardType: string;
      status: string;
      counter: string;
      slot: Row;
      customerId?: number | null;
    }> = [
      { seq: 101, name: 'Ramesh Verma', card: 'MH-204-1102', cardType: 'AAY', status: 'COMPLETED', counter: 'Counter 1', slot: fps204MorningSlot },
      { seq: 102, name: 'Sunita Devi', card: 'MH-204-2231', cardType: 'BPL', status: 'COMPLETED', counter: 'Counter 2', slot: fps204MorningSlot },
      { seq: 103, name: 'Prakash Nair', card: 'MH-204-3345', cardType: 'PHH', status: 'COMPLETED', counter: 'Counter 1', slot: fps204MorningSlot },
      { seq: 104, name: 'Meera Kulkarni', card: 'MH-204-4410', cardType: 'BPL', status: 'SERVING', counter: 'Counter 1', slot: fps204MorningSlot },
      { seq: 105, name: 'Vikram Patel', card: 'MH-204-5520', cardType: 'PHH', status: 'WAITING', counter: 'Counter 2', slot: fps204MorningSlot },
      { seq: 106, name: 'Anita Deshmukh', card: 'MH-204-6634', cardType: 'AAY', status: 'CONFIRMED', counter: 'Counter 1', slot: fps204LateSlot },
      { seq: 107, name: 'Suresh Yadav', card: 'MH-204-7748', cardType: 'BPL', status: 'CONFIRMED', counter: 'Counter 2', slot: fps204LateSlot },
      { seq: 108, name: 'Kavita Joshi', card: 'MH-204-8890', cardType: 'PHH', status: 'CONFIRMED', counter: 'Counter 1', slot: fps204LateSlot },
    ];
    for (let i = 0; i < sampleQueue.length; i++) {
      const sq = sampleQueue[i];
      const isServing = sq.status === 'SERVING';
      const isCompleted = sq.status === 'COMPLETED';
      insertOne('tokens', {
        tokenNo: `RS-204-${shortDate}-${sq.seq}`,
        customerId: sq.customerId ?? null,
        slotId: sq.slot.id,
        shopCode: 'FPS-204',
        bookingDate: today,
        slotLabel: sq.slot.label,
        guestName: sq.name,
        guestCard: sq.card,
        guestCardType: sq.cardType,
        guestPhone: null,
        isAssisted: true,
        counter: sq.counter,
        status: sq.status,
        queueOrder: i + 1,
        requestedItems: [],
        graceUntil: isServing ? new Date(Date.now() + 13 * 60 * 1000) : null,
        completedAt: isCompleted ? new Date(Date.now() - (30 - i * 8) * 60 * 1000) : null,
      });
      if (!isCompleted) sq.slot.booked += 1;
    }
    if (demoCustomer) {
      insertOne('notifications', {
        customerId: demoCustomer.id,
        tokenId: null,
        type: 'INFO',
        title: 'Welcome to RationShaathi',
        message: 'Running in local preview mode with sample FPS-204 queue and stock data. Book a slot anytime from Get Token.',
        channel: 'in_app',
        isRead: false,
      });
    }
  }

  return { tables, seq, insertOne };
}

function createQueryRunner(store: ReturnType<typeof createMockStore>) {
  function select(projection?: Record<string, any>) {
    return {
      from(tableObj: any) {
        const baseTable = getTableName(tableObj);
        const joins: Array<{ type: 'inner' | 'left'; table: string; on: any }> = [];
        let whereExpr: any = null;
        let orderExprs: any[] = [];
        let limitNum: number | null = null;

        const builder: any = {
          innerJoin(joinTable: any, onExpr: any) {
            joins.push({ type: 'inner', table: getTableName(joinTable), on: onExpr });
            return builder;
          },
          leftJoin(joinTable: any, onExpr: any) {
            joins.push({ type: 'left', table: getTableName(joinTable), on: onExpr });
            return builder;
          },
          where(cond: any) {
            whereExpr = cond;
            return builder;
          },
          orderBy(...exprs: any[]) {
            orderExprs = exprs;
            return builder;
          },
          limit(n: number) {
            limitNum = n;
            return builder;
          },
          then(resolve: (v: any) => any, reject?: (e: any) => any) {
            try {
              const baseRows = store.tables[baseTable] || [];
              let joinedList: Array<Record<string, Row | null>> = baseRows.map((r) => ({ [baseTable]: r }));

              for (const j of joins) {
                const nextList: Array<Record<string, Row | null>> = [];
                const jRows = store.tables[j.table] || [];
                for (const acc of joinedList) {
                  let matched = false;
                  for (const jr of jRows) {
                    const candidate = { ...acc, [j.table]: jr };
                    if (evaluateWhere(j.on, candidate)) {
                      nextList.push(candidate);
                      matched = true;
                    }
                  }
                  if (!matched && j.type === 'left') {
                    nextList.push({ ...acc, [j.table]: null });
                  }
                }
                joinedList = nextList;
              }

              if (whereExpr) {
                joinedList = joinedList.filter((j) => evaluateWhere(whereExpr, j));
              }

              // Handle SELECT count(*)::int aggregations
              const isCountOnly =
                projection &&
                Object.keys(projection).length === 1 &&
                isSqlObj(Object.values(projection)[0]) &&
                flattenSqlChunks(Object.values(projection)[0])
                  .filter((t): t is { kind: 'text'; text: string } => t.kind === 'text')
                  .map((t) => t.text)
                  .join('')
                  .toLowerCase()
                  .includes('count(');

              if (isCountOnly && projection) {
                const key = Object.keys(projection)[0];
                return Promise.resolve([{ [key]: joinedList.length }]).then(resolve, reject);
              }

              if (orderExprs.length > 0) {
                const parsedOrders = orderExprs.map((oe) => {
                  const flat = flattenSqlChunks(oe);
                  const col = flat.find((t): t is { kind: 'col'; table: string; col: string } => t.kind === 'col');
                  const text = flat
                    .filter((t): t is { kind: 'text'; text: string } => t.kind === 'text')
                    .map((t) => t.text)
                    .join('')
                    .toLowerCase();
                  return { col, desc: text.includes('desc') };
                });
                joinedList.sort((a, b) => {
                  for (const ord of parsedOrders) {
                    if (!ord.col) continue;
                    const va = getValueFromJoined(a, ord.col);
                    const vb = getValueFromJoined(b, ord.col);
                    const cmp = compareValues(va, vb);
                    if (cmp !== 0) return ord.desc ? -cmp : cmp;
                  }
                  return 0;
                });
              }

              if (limitNum !== null) {
                joinedList = joinedList.slice(0, limitNum);
              }

              const result = joinedList.map((j) => projectRow(projection, j, baseTable));
              return Promise.resolve(result).then(resolve, reject);
            } catch (err) {
              return Promise.reject(err).then(resolve, reject);
            }
          },
        };
        return builder;
      },
    };
  }

  function insert(tableObj: any) {
    const tableName = getTableName(tableObj);
    return {
      values(vals: Row | Row[]) {
        let ignoreConflict = false;
        let returnProj: Record<string, any> | undefined = undefined;
        let hasReturning = false;

        const builder: any = {
          onConflictDoNothing() {
            ignoreConflict = true;
            return builder;
          },
          returning(proj?: Record<string, any>) {
            hasReturning = true;
            returnProj = proj;
            return builder;
          },
          then(resolve: (v: any) => any, reject?: (e: any) => any) {
            try {
              const items = Array.isArray(vals) ? vals : [vals];
              const inserted: Row[] = [];
              for (const item of items) {
                const row = store.insertOne(tableName, item, ignoreConflict);
                if (row) inserted.push(row);
              }
              const out = hasReturning
                ? inserted.map((r) => projectRow(returnProj, { [tableName]: r }, tableName))
                : inserted;
              return Promise.resolve(out).then(resolve, reject);
            } catch (err) {
              return Promise.reject(err).then(resolve, reject);
            }
          },
        };
        return builder;
      },
    };
  }

  function update(tableObj: any) {
    const tableName = getTableName(tableObj);
    return {
      set(patch: Row) {
        let whereExpr: any = null;
        let returnProj: Record<string, any> | undefined = undefined;
        let hasReturning = false;

        const builder: any = {
          where(cond: any) {
            whereExpr = cond;
            return builder;
          },
          returning(proj?: Record<string, any>) {
            hasReturning = true;
            returnProj = proj;
            return builder;
          },
          then(resolve: (v: any) => any, reject?: (e: any) => any) {
            try {
              const rows = store.tables[tableName] || [];
              const updated: Row[] = [];
              for (const r of rows) {
                if (!whereExpr || evaluateWhere(whereExpr, { [tableName]: r })) {
                  Object.assign(r, patch);
                  updated.push({ ...r });
                }
              }
              const out = hasReturning
                ? updated.map((r) => projectRow(returnProj, { [tableName]: r }, tableName))
                : updated;
              return Promise.resolve(out).then(resolve, reject);
            } catch (err) {
              return Promise.reject(err).then(resolve, reject);
            }
          },
        };
        return builder;
      },
    };
  }

  function del(tableObj: any) {
    const tableName = getTableName(tableObj);
    let whereExpr: any = null;
    const builder: any = {
      where(cond: any) {
        whereExpr = cond;
        return builder;
      },
      then(resolve: (v: any) => any, reject?: (e: any) => any) {
        try {
          const rows = store.tables[tableName] || [];
          store.tables[tableName] = whereExpr
            ? rows.filter((r) => !evaluateWhere(whereExpr, { [tableName]: r }))
            : [];
          return Promise.resolve([]).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      },
    };
    return builder;
  }

  async function execute(sqlObj: any): Promise<{ rows: Row[] }> {
    const flat = flattenSqlChunks(sqlObj);
    const params = flat.filter((t): t is { kind: 'param'; value: any } => t.kind === 'param').map((t) => t.value);
    const rawSql = flat
      .map((t) => (t.kind === 'text' ? t.text : t.kind === 'col' ? t.col : '?'))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();

    // 1. Advisory lock
    if (rawSql.includes('PG_ADVISORY_XACT_LOCK')) {
      return { rows: [] };
    }

    // 2. MAX(queue_order)
    if (rawSql.includes('MAX(QUEUE_ORDER)') && rawSql.includes('FROM TOKENS')) {
      const [shopCode, bookingDate] = params;
      const matches = store.tables.tokens.filter(
        (t) => t.shopCode === shopCode && t.bookingDate === bookingDate
      );
      const maxOrder = matches.reduce((m, t) => Math.max(m, Number(t.queueOrder || 0)), 0);
      return { rows: [{ max_order: maxOrder }] };
    }

    // 3. Find existing cycle token (customer_id, shop_code, booking_date, status <> 'CANCELLED')
    if (
      rawSql.includes('FROM TOKENS') &&
      rawSql.includes('CUSTOMER_ID =') &&
      rawSql.includes('SHOP_CODE =') &&
      rawSql.includes('BOOKING_DATE =')
    ) {
      const [customerId, shopCode, bookingDate, excludeId] = params;
      const activeSet = new Set(['SERVING', 'WAITING', 'CONFIRMED', 'BOOKED', 'RESCHEDULED']);
      const matches = store.tables.tokens
        .filter(
          (t) =>
            t.customerId === customerId &&
            t.shopCode === shopCode &&
            t.bookingDate === bookingDate &&
            t.status !== 'CANCELLED' &&
            (excludeId === undefined || t.id !== excludeId)
        )
        .sort((a, b) => {
          const ra = activeSet.has(a.status) ? 0 : 1;
          const rb = activeSet.has(b.status) ? 0 : 1;
          if (ra !== rb) return ra - rb;
          return b.id - a.id;
        });
      return { rows: matches.length ? [toSnakeRow('tokens', matches[0])!] : [] };
    }

    // 4. Find existing active date token (customer_id, booking_date, status IN (...))
    if (
      rawSql.includes('FROM TOKENS') &&
      rawSql.includes('CUSTOMER_ID =') &&
      rawSql.includes('BOOKING_DATE =')
    ) {
      const [customerId, bookingDate, excludeId] = params;
      const activeSet = new Set(['BOOKED', 'CONFIRMED', 'WAITING', 'SERVING', 'RESCHEDULED']);
      const matches = store.tables.tokens
        .filter(
          (t) =>
            t.customerId === customerId &&
            t.bookingDate === bookingDate &&
            activeSet.has(t.status) &&
            (excludeId === undefined || t.id !== excludeId)
        )
        .sort((a, b) => b.id - a.id);
      return { rows: matches.length ? [toSnakeRow('tokens', matches[0])!] : [] };
    }

    // 5. SELECT * FROM tokens WHERE id = ? FOR UPDATE
    if (rawSql.includes('FROM TOKENS') && rawSql.includes('WHERE ID =')) {
      const [id] = params;
      const found = store.tables.tokens.find((t) => t.id === Number(id));
      return { rows: found ? [toSnakeRow('tokens', found)!] : [] };
    }

    // 6. SELECT ... FROM slots WHERE id = ? FOR UPDATE
    if (rawSql.includes('FROM SLOTS') && rawSql.includes('WHERE ID =')) {
      const [id] = params;
      const found = store.tables.slots.find((s) => s.id === Number(id));
      return { rows: found ? [toSnakeRow('slots', found)!] : [] };
    }

    // 7. UPDATE slots SET booked = GREATEST(0, booked - 1) WHERE id = ?
    if (rawSql.includes('UPDATE SLOTS') && rawSql.includes('GREATEST(0, BOOKED - 1)')) {
      const [id] = params;
      const slot = store.tables.slots.find((s) => s.id === Number(id));
      if (slot) slot.booked = Math.max(0, Number(slot.booked) - 1);
      return { rows: [] };
    }

    // 8. UPDATE slots SET booked = booked + 1 WHERE id = ?
    if (rawSql.includes('UPDATE SLOTS') && rawSql.includes('BOOKED + 1')) {
      const [id] = params;
      const slot = store.tables.slots.find((s) => s.id === Number(id));
      if (slot) slot.booked = Number(slot.booked) + 1;
      return { rows: [] };
    }

    // 9. SELECT ... FROM inventory WHERE id = ? FOR UPDATE
    if (rawSql.includes('FROM INVENTORY') && rawSql.includes('WHERE ID =')) {
      const [id] = params;
      const found = store.tables.inventory.find((i) => i.id === Number(id));
      return { rows: found ? [toSnakeRow('inventory', found)!] : [] };
    }

    // 10. UPDATE inventory SET available = available - ? WHERE id = ? AND available >= ?
    if (rawSql.includes('UPDATE INVENTORY') && rawSql.includes('AVAILABLE = AVAILABLE -')) {
      const [qty, id, minQty] = params;
      const item = store.tables.inventory.find((i) => i.id === Number(id));
      if (item && Number(item.available) >= Number(minQty)) {
        item.available = Number(item.available) - Number(qty);
      }
      return { rows: [] };
    }

    return { rows: [] };
  }

  async function transaction<T>(fn: (tx: typeof api) => Promise<T>): Promise<T> {
    // Snapshot all tables so errors roll back atomically
    const snapshot = JSON.stringify(store.tables);
    const seqSnap = { ...store.seq };
    try {
      return await fn(api);
    } catch (err) {
      const parsed = JSON.parse(snapshot, (_k, v) => {
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) {
          return new Date(v);
        }
        return v;
      });
      for (const k of Object.keys(store.tables)) {
        store.tables[k] = parsed[k] || [];
      }
      Object.assign(store.seq, seqSnap);
      throw err;
    }
  }

  const api = {
    select,
    insert,
    update,
    delete: del,
    execute,
    transaction,
  };

  return api;
}

export function createMockDb() {
  const store = createMockStore();
  return createQueryRunner(store);
}
