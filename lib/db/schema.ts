import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name"),
  pointsBalance: integer("points_balance").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userDeliveryProfiles = pgTable("user_delivery_profiles", {
  userId: text("user_id").primaryKey(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  phone: text("phone"),
  address: text("address"),
  postcode: text("postcode"),
  city: text("city"),
  country: text("country").notNull().default("FR"),
  relayCode: text("relay_code"),
  relayName: text("relay_name"),
  relayAddress: text("relay_address"),
  relayPostcode: text("relay_postcode"),
  relayCity: text("relay_city"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const passwordResets = pgTable("password_resets", {
  token: text("token").primaryKey(),
  userId: text("user_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stockOverrides = pgTable(
  "stock_overrides",
  {
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    stock: integer("stock").notNull(),
    priceCents: integer("price_cents"),
    rarity: text("rarity"),
    condition: text("condition"),
    image: text("image"),
    imageBack: text("image_back"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.cardId, t.variant] })],
);

export const hiddenVariants = pgTable(
  "hidden_variants",
  {
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.cardId, t.variant] })],
);

export const processedEvents = pgTable("processed_events", {
  eventId: text("event_id").primaryKey(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stockReservations = pgTable(
  "stock_reservations",
  {
    reservationId: text("reservation_id").notNull(),
    stripeSessionId: text("stripe_session_id"),
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    quantity: integer("quantity").notNull(),
    status: text("status").notNull().default("reserved"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.reservationId, t.cardId, t.variant] })],
);

export const favoriteCards = pgTable(
  "favorite_cards",
  {
    userId: text("user_id").notNull(),
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.cardId, t.variant] })],
);

export const favoriteSleeves = pgTable(
  "favorite_sleeves",
  {
    userId: text("user_id").notNull(),
    sleeveId: text("sleeve_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.sleeveId] })],
);

export const reviews = pgTable("reviews", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  rating: integer("rating").notNull(),
  comment: text("comment").notNull(),
  status: text("status").notNull().default("approved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cardOverrides = pgTable("card_overrides", {
  cardId: text("card_id").primaryKey(),
  name: text("name"),
  condition: text("condition"),
  image: text("image"),
  imageBack: text("image_back"),
  description: text("description"),
  weightGrams: integer("weight_grams"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  stripeSessionId: text("stripe_session_id").notNull(),
  userId: text("user_id"),
  customerEmail: text("customer_email"),
  customerName: text("customer_name"),
  customerPhone: text("customer_phone"),
  country: text("country"),
  relayCode: text("relay_code"),
  relayName: text("relay_name"),
  relayAddress: text("relay_address"),
  relayPostcode: text("relay_postcode"),
  relayCity: text("relay_city"),
  mondialRelayExpeditionNumber: text("mondial_relay_expedition_number"),
  mondialRelayLabelUrl: text("mondial_relay_label_url"),
  mondialRelayError: text("mondial_relay_error"),
  status: text("status").notNull().default("paid"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orderAnalytics = pgTable("order_analytics", {
  orderId: text("order_id").primaryKey(),
  stripeSessionId: text("stripe_session_id").notNull(),
  amountSubtotalEuros: numeric("amount_subtotal_euros", {
    precision: 10,
    scale: 2,
    mode: "number",
  }),
  amountTotalEuros: numeric("amount_total_euros", {
    precision: 10,
    scale: 2,
    mode: "number",
  }),
  shippingTotalEuros: numeric("shipping_total_euros", {
    precision: 10,
    scale: 2,
    mode: "number",
  }),
  discountTotalEuros: numeric("discount_total_euros", {
    precision: 10,
    scale: 2,
    mode: "number",
  }),
  currency: text("currency").notNull().default("eur"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const activeVisitors = pgTable("active_visitors", {
  visitorId: text("visitor_id").primaryKey(),
  userId: text("user_id"),
  userEmail: text("user_email"),
  path: text("path"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const visitorDailyStats = pgTable(
  "visitor_daily_stats",
  {
    visitorId: text("visitor_id").notNull(),
    day: text("day").notNull(),
    userId: text("user_id"),
    userEmail: text("user_email"),
    firstPath: text("first_path"),
    lastPath: text("last_path"),
    pingCount: integer("ping_count").notNull().default(1),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.visitorId, t.day] })],
);

export const visitorHourlyStats = pgTable(
  "visitor_hourly_stats",
  {
    visitorId: text("visitor_id").notNull(),
    hour: text("hour").notNull(),
    day: text("day").notNull(),
    userId: text("user_id"),
    userEmail: text("user_email"),
    firstPath: text("first_path"),
    lastPath: text("last_path"),
    pingCount: integer("ping_count").notNull().default(1),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.visitorId, t.hour] })],
);

export type CartSnapshotItem = {
  type: "card" | "sleeve";
  id: string;
  variant?: string;
  name: string;
  number?: string;
  serieName?: string;
  image?: string | null;
  rarity?: string;
  condition?: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  href: string;
};

export const cartSnapshots = pgTable("cart_snapshots", {
  cartId: text("cart_id").primaryKey(),
  userId: text("user_id"),
  userEmail: text("user_email"),
  userName: text("user_name"),
  itemCount: integer("item_count").notNull().default(0),
  totalCents: integer("total_cents").notNull().default(0),
  items: jsonb("items").notNull().$type<CartSnapshotItem[]>().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orderPreparationItems = pgTable(
  "order_preparation_items",
  {
    orderId: text("order_id").notNull(),
    itemKey: text("item_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.itemKey] })],
);

// Cartes creees depuis l'admin. Elles n'ont aucune contrepartie dans
// lib/catalog/cards/*.ts : cette ligne est leur seule existence.
// Remise attribuee a un client depuis l'admin. Contrairement a un code promo,
// elle est liee au compte : rien a saisir, rien a faire correspondre.
export const userDiscounts = pgTable("user_discounts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  type: text("type").notNull(), // percent | amount
  percent: integer("percent"),
  amountOffCents: integer("amount_off_cents"),
  note: text("note"),
  status: text("status").notNull().default("active"), // active | used
  orderId: text("order_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

export const customCards = pgTable("custom_cards", {
  cardId: text("card_id").primaryKey(),
  serieId: text("serie_id").notNull(),
  name: text("name").notNull(),
  number: text("number").notNull(),
  rarity: text("rarity").notNull(),
  priceCents: integer("price_cents").notNull().default(0),
  stock: integer("stock").notNull().default(0),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sleeveOverrides = pgTable("sleeve_overrides", {
  sleeveId: text("sleeve_id").primaryKey(),
  name: text("name"),
  description: text("description"),
  priceCents: integer("price_cents").notNull().default(0),
  stock: integer("stock").notNull().default(0),
  active: boolean("active").notNull().default(true),
  image: text("image"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const loyaltyLedger = pgTable("loyalty_ledger", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  orderId: text("order_id"),
  delta: integer("delta").notNull(),
  reason: text("reason").notNull(),
  balanceAfter: integer("balance_after").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tickets = pgTable("tickets", {
  id: text("id").primaryKey(),
  subject: text("subject").notNull(),
  email: text("email").notNull(),
  name: text("name"),
  phone: text("phone"),
  message: text("message").notNull(),
  status: text("status").notNull().default("open"),
  adminResponse: text("admin_response"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Reglages globaux du site modifiables depuis l'admin (cle -> valeur JSON).
// Ex. "free_shipping_promo" : promo livraison offerte sur tout le site.
export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Tentatives par IP pour limiter les abus (connexion admin, mot de passe
// oublie, formulaire de contact). "scope" distingue chaque formulaire.
export const adminLoginAttempts = pgTable("admin_login_attempts", {
  id: text("id").primaryKey(),
  scope: text("scope").notNull().default("admin_login"),
  ip: text("ip").notNull(),
  success: boolean("success").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Lignes de ventes Whatnot deja retirees du stock (une ligne = commande + SKU).
export const whatnotSaleImports = pgTable("whatnot_sale_imports", {
  id: text("id").primaryKey(),
  lineKey: text("line_key").notNull().unique(),
  cardId: text("card_id").notNull(),
  variant: text("variant").notNull(),
  quantity: integer("quantity").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Compta (migration drizzle/0023_compta.sql) ---

export const comptaExpenses = pgTable(
  "compta_expenses",
  {
    id: text("id").primaryKey(),
    date: date("date", { mode: "string" }).notNull(),
    supplier: text("supplier").notNull(),
    category: text("category").notNull(),
    amountCents: integer("amount_cents").notNull(),
    paymentMethod: text("payment_method"),
    note: text("note"),
    receiptUrl: text("receipt_url"),
    recurringId: text("recurring_id"),
    period: text("period"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("compta_expenses_date_idx").on(t.date),
    uniqueIndex("compta_expenses_recurring_period_uq").on(t.recurringId, t.period),
  ],
);

export const comptaRecurring = pgTable("compta_recurring", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  supplier: text("supplier").notNull(),
  category: text("category").notNull(),
  amountCents: integer("amount_cents").notNull(),
  dayOfMonth: integer("day_of_month").notNull().default(1),
  active: boolean("active").notNull().default(true),
  startMonth: text("start_month").notNull(),
  generatedThrough: text("generated_through"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const comptaSales = pgTable(
  "compta_sales",
  {
    id: text("id").primaryKey(),
    date: date("date", { mode: "string" }).notNull(),
    channel: text("channel").notNull(),
    label: text("label").notNull(),
    grossCents: integer("gross_cents").notNull(),
    feesCents: integer("fees_cents").notNull().default(0),
    importKey: text("import_key").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("compta_sales_date_idx").on(t.date)],
);

export const comptaStripeFees = pgTable("compta_stripe_fees", {
  stripeSessionId: text("stripe_session_id").primaryKey(),
  feeCents: integer("fee_cents").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Compta marges (migration drizzle/0024_compta_marges.sql) ---

export const comptaPurchaseLines = pgTable(
  "compta_purchase_lines",
  {
    id: text("id").primaryKey(),
    expenseId: text("expense_id").notNull(),
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    quantity: integer("quantity").notNull(),
    unitCostCents: integer("unit_cost_cents").notNull(),
  },
  (t) => [index("compta_purchase_lines_expense_idx").on(t.expenseId)],
);

export const comptaOrderItems = pgTable(
  "compta_order_items",
  {
    stripeSessionId: text("stripe_session_id").notNull(),
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
  },
  (t) => [
    unique("compta_order_items_session_card_variant_uq").on(
      t.stripeSessionId,
      t.cardId,
      t.variant,
    ),
  ],
);

export const comptaSaleItems = pgTable(
  "compta_sale_items",
  {
    id: text("id").primaryKey(),
    saleId: text("sale_id").notNull(),
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
  },
  (t) => [index("compta_sale_items_sale_idx").on(t.saleId)],
);

export const comptaSaleStockRemovals = pgTable(
  "compta_sale_stock_removals",
  {
    saleId: text("sale_id").notNull(),
    cardId: text("card_id").notNull(),
    variant: text("variant").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.saleId, t.cardId, t.variant] })],
);

export const comptaPlatformFees = pgTable(
  "compta_platform_fees",
  {
    id: text("id").primaryKey(),
    channel: text("channel").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    percentBp: integer("percent_bp").notNull(),
    fixedCents: integer("fixed_cents").notNull().default(0),
  },
  (t) => [unique("compta_platform_fees_channel_start_uq").on(t.channel, t.startDate)],
);

export const comptaSaleShipping = pgTable("compta_sale_shipping", {
  saleId: text("sale_id").primaryKey(),
  shippingCents: integer("shipping_cents").notNull(),
  inGross: boolean("in_gross").notNull().default(true),
});

export const comptaOrderItemsChecked = pgTable("compta_order_items_checked", {
  stripeSessionId: text("stripe_session_id").primaryKey(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  cardLines: integer("card_lines").notNull(),
  unpricedLines: integer("unpriced_lines").notNull().default(0),
});
