import { boolean, customType, decimal, index, int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/** Binary file contents (up to 16 MB per row). Used for product photos. */
const mediumBlob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "mediumblob",
});

export const userRoles = ["user", "customer", "admin", "shop_owner", "delivery_boy"] as const;
export const residentVerificationStatuses = ["pending", "verified", "rejected"] as const;
export { ORDER_STATUSES as orderStatuses, ORDER_ITEM_STATUSES as orderItemStatuses } from "../../shared/order-flow";
import { ORDER_ITEM_STATUSES, ORDER_STATUSES } from "../../shared/order-flow";
import { ACCOUNT_STATUSES, DELIVERY_STATUSES } from "../../shared/delivery-flow";
import { VEHICLE_TYPES } from "../../shared/rider";
import { DOC_TYPES, KYC_STATUSES } from "../../shared/shop-kyc";
export { ACCOUNT_STATUSES as accountStatuses, DELIVERY_STATUSES as deliveryStatuses } from "../../shared/delivery-flow";
export const paymentStatuses = ["pending", "paid", "failed", "refunded"] as const;
export const paymentMethods = ["online_checkout", "upi_qr", "cash_on_delivery", "pay_after_delivery"] as const;

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", userRoles).default("customer").notNull(),
  /** Only "active" accounts can log in. Delivery boys start as "pending" until the owner activates them. */
  accountStatus: mysqlEnum("accountStatus", ACCOUNT_STATUSES).default("active").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const residentProfiles = mysqlTable("residentProfiles", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  phone: varchar("phone", { length: 32 }),
  fullName: varchar("fullName", { length: 160 }),
  passwordHash: varchar("passwordHash", { length: 255 }),
  blockNumber: varchar("blockNumber", { length: 32 }),
  flatNumber: varchar("flatNumber", { length: 32 }),
  apartmentUnit: varchar("apartmentUnit", { length: 32 }).notNull(),
  /** Delivery address asked at the first order (blueprint: House No., Block/Society, Area, PIN, Full Address). */
  houseNumber: varchar("houseNumber", { length: 32 }),
  society: varchar("society", { length: 120 }),
  area: varchar("area", { length: 120 }),
  pinCode: varchar("pinCode", { length: 10 }),
  fullAddress: varchar("fullAddress", { length: 500 }),
  /** GPS point captured with "Use my current location" when the address is saved (2 KM rule). */
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  locationAccuracyMeters: int("locationAccuracyMeters"),
  locationCapturedAt: timestamp("locationCapturedAt"),
  building: varchar("building", { length: 64 }).default("GreenGate Residences").notNull(),
  verificationStatus: mysqlEnum("verificationStatus", residentVerificationStatuses).default("pending").notNull(),
  verificationNote: varchar("verificationNote", { length: 255 }),
  phoneVerifiedAt: timestamp("phoneVerifiedAt"),
  verifiedAt: timestamp("verifiedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const shops = mysqlTable("shops", {
  id: int("id").autoincrement().primaryKey(),
  ownerUserId: int("ownerUserId"),
  name: varchar("name", { length: 120 }).notNull(),
  description: text("description"),
  status: mysqlEnum("status", ["active", "paused"]).default("active").notNull(),
  commissionRate: decimal("commissionRate", { precision: 5, scale: 2 }).default("12.50").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const categories = mysqlTable("categories", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  description: varchar("description", { length: 255 }),
  displayOrder: int("displayOrder").default(0).notNull(),
  isActive: boolean("isActive").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const catalogProducts = mysqlTable("catalogProducts", {
  id: int("id").autoincrement().primaryKey(),
  shopId: int("shopId").notNull(),
  categoryId: int("categoryId"),
  shopifyProductId: varchar("shopifyProductId", { length: 255 }).unique(),
  shopifyVariantId: varchar("shopifyVariantId", { length: 255 }),
  handle: varchar("handle", { length: 160 }).notNull().unique(),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description"),
  imageUrl: text("imageUrl"),
  /** All photos as a JSON list, cover first (up to 5). imageUrl always holds the cover. */
  imageUrls: text("imageUrls"),
  countryOfOrigin: varchar("countryOfOrigin", { length: 80 }).default("India").notNull(),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  compareAtPrice: decimal("compareAtPrice", { precision: 10, scale: 2 }),
  stockQuantity: int("stockQuantity").default(0).notNull(),
  unitLabel: varchar("unitLabel", { length: 40 }).default("each").notNull(),
  isAvailable: boolean("isAvailable").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const carts = mysqlTable("carts", {
  id: int("id").autoincrement().primaryKey(),
  customerUserId: int("customerUserId").notNull(),
  shopifyCartId: varchar("shopifyCartId", { length: 255 }).unique(),
  status: mysqlEnum("status", ["active", "converted", "abandoned"]).default("active").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const cartItems = mysqlTable("cartItems", {
  id: int("id").autoincrement().primaryKey(),
  cartId: int("cartId").notNull(),
  catalogProductId: int("catalogProductId"),
  shopifyVariantId: varchar("shopifyVariantId", { length: 255 }),
  quantity: int("quantity").notNull(),
  unitPriceSnapshot: decimal("unitPriceSnapshot", { precision: 10, scale: 2 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const orders = mysqlTable("orders", {
  id: int("id").autoincrement().primaryKey(),
  orderNumber: varchar("orderNumber", { length: 36 }).notNull().unique(),
  customerUserId: int("customerUserId").notNull(),
  shopId: int("shopId").notNull(),
  deliveryUserId: int("deliveryUserId"),
  apartmentUnit: varchar("apartmentUnit", { length: 32 }).notNull(),
  status: mysqlEnum("status", ORDER_STATUSES).default("placed").notNull(),
  paymentStatus: mysqlEnum("paymentStatus", paymentStatuses).default("pending").notNull(),
  paymentMethod: mysqlEnum("paymentMethod", paymentMethods).default("online_checkout").notNull(),
  paymentProvider: varchar("paymentProvider", { length: 64 }).default("shopify_checkout").notNull(),
  subtotal: decimal("subtotal", { precision: 10, scale: 2 }).notNull(),
  deliveryFee: decimal("deliveryFee", { precision: 10, scale: 2 }).default("0.00").notNull(),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  note: varchar("note", { length: 500 }),
  placedAt: timestamp("placedAt").defaultNow().notNull(),
  confirmedAt: timestamp("confirmedAt"),
  outForDeliveryAt: timestamp("outForDeliveryAt"),
  deliveredAt: timestamp("deliveredAt"),
  packedAt: timestamp("packedAt"),
  cancelledAt: timestamp("cancelledAt"),
  cancelReason: varchar("cancelReason", { length: 255 }),
  cancelledByRole: varchar("cancelledByRole", { length: 32 }),
  /** 4-digit code the customer tells the rider at the door. Only the customer (and owner) can see it. */
  deliveryOtp: varchar("deliveryOtp", { length: 6 }),
  deliveryOtpAttempts: int("deliveryOtpAttempts").default(0).notNull(),
  /** Photo the rider takes when handing over the order. */
  deliveryPhotoUrl: varchar("deliveryPhotoUrl", { length: 300 }),
  /** Customer's GPS point at the time of the order (for the 2 KM check and navigation). */
  deliveryLatitude: decimal("deliveryLatitude", { precision: 10, scale: 7 }),
  deliveryLongitude: decimal("deliveryLongitude", { precision: 10, scale: 7 }),
  /** Rider earning for this order (snapshot at delivery). */
  riderPayout: decimal("riderPayout", { precision: 10, scale: 2 }),
  /** Automatic assignment progress: searching / offered / no_rider / assigned / manual. */
  dispatchState: varchar("dispatchState", { length: 16 }),
  /** Copy of the customer's name and address at the time of the order (the profile may change later). */
  customerName: varchar("customerName", { length: 160 }),
  deliveryAddress: varchar("deliveryAddress", { length: 700 }),
  /** Delivery boy's step for this order. Empty until the owner assigns a delivery boy. */
  deliveryStatus: mysqlEnum("deliveryStatus", DELIVERY_STATUSES),
  assignedAt: timestamp("assignedAt"),
  acceptedAt: timestamp("acceptedAt"),
  pickedUpAt: timestamp("pickedUpAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const orderItems = mysqlTable("orderItems", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull(),
  catalogProductId: int("catalogProductId"),
  title: varchar("title", { length: 160 }).notNull(),
  variantTitle: varchar("variantTitle", { length: 100 }),
  quantity: int("quantity").notNull(),
  unitPrice: decimal("unitPrice", { precision: 10, scale: 2 }).notNull(),
  lineTotal: decimal("lineTotal", { precision: 10, scale: 2 }).notNull(),
  itemStatus: mysqlEnum("itemStatus", ORDER_ITEM_STATUSES).default("ok").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const payments = mysqlTable("payments", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().unique(),
  provider: varchar("provider", { length: 64 }).notNull(),
  providerReference: varchar("providerReference", { length: 255 }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 8 }).default("USD").notNull(),
  status: mysqlEnum("status", paymentStatuses).default("pending").notNull(),
  paidAt: timestamp("paidAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const commissions = mysqlTable("commissions", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().unique(),
  shopId: int("shopId").notNull(),
  commissionRate: decimal("commissionRate", { precision: 5, scale: 2 }).notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  status: mysqlEnum("status", ["pending", "earned", "paid"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const exchangeRequests = mysqlTable("exchangeRequests", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull(),
  customerUserId: int("customerUserId").notNull(),
  reason: varchar("reason", { length: 500 }).notNull(),
  status: mysqlEnum("status", ["requested", "approved", "rejected", "completed"]).default("requested").notNull(),
  resolutionNote: varchar("resolutionNote", { length: 500 }),
  reviewedByUserId: int("reviewedByUserId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const vehicleServiceRequests = mysqlTable("vehicleServiceRequests", {
  id: int("id").autoincrement().primaryKey(),
  residentUserId: int("residentUserId").notNull(),
  serviceKind: mysqlEnum("serviceKind", ["electrician", "plumber", "tuition", "fitness", "car", "bike"]).notNull(),
  phone: varchar("phone", { length: 32 }).notNull(),
  blockNumber: varchar("blockNumber", { length: 32 }).notNull(),
  flatNumber: varchar("flatNumber", { length: 32 }).notNull(),
  selectedServices: text("selectedServices").notNull(),
  issueDescription: varchar("issueDescription", { length: 500 }).notNull(),
  status: mysqlEnum("status", ["submitted", "contacted", "closed"]).default("submitted").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const notifications = mysqlTable("notifications", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  orderId: int("orderId"),
  audienceRole: mysqlEnum("audienceRole", userRoles).notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  body: text("body").notNull(),
  type: varchar("type", { length: 64 }).default("order_update").notNull(),
  actionUrl: varchar("actionUrl", { length: 255 }),
  isRead: boolean("isRead").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const banners = mysqlTable("banners", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 160 }).notNull(),
  subtitle: varchar("subtitle", { length: 255 }),
  imageUrl: text("imageUrl"),
  actionUrl: varchar("actionUrl", { length: 255 }),
  isActive: boolean("isActive").default(true).notNull(),
  displayOrder: int("displayOrder").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const appSettings = mysqlTable("appSettings", {
  id: int("id").autoincrement().primaryKey(),
  settingKey: varchar("settingKey", { length: 100 }).notNull().unique(),
  settingValue: text("settingValue").notNull(),
  updatedByUserId: int("updatedByUserId"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type ResidentProfile = typeof residentProfiles.$inferSelect;
/** Uploaded product photos, kept in the database so no outside storage service is needed. */
export const mediaFiles = mysqlTable("mediaFiles", {
  id: int("id").autoincrement().primaryKey(),
  storageKey: varchar("storageKey", { length: 191 }).notNull().unique(),
  mimeType: varchar("mimeType", { length: 64 }).notNull(),
  sizeBytes: int("sizeBytes").notNull(),
  data: mediumBlob("data").notNull(),
  uploadedByUserId: int("uploadedByUserId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type UserRole = (typeof userRoles)[number];

export const communityInvites = mysqlTable("communityInvites", {
  id: int("id").autoincrement().primaryKey(),
  phone: varchar("phone", { length: 32 }).notNull().unique(),
  name: varchar("name", { length: 120 }),
  apartmentUnit: varchar("apartmentUnit", { length: 32 }).notNull(),
  invitedByUserId: int("invitedByUserId"),
  status: mysqlEnum("status", ["pending", "joined", "revoked"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Delivery team: one row per delivery boy. Only the owner/admin can create these. */
export const deliveryPartners = mysqlTable("deliveryPartners", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  fullName: varchar("fullName", { length: 120 }).notNull(),
  phone: varchar("phone", { length: 32 }).notNull().unique(),
  notes: varchar("notes", { length: 500 }),
  createdByUserId: int("createdByUserId").notNull(),
  activatedByUserId: int("activatedByUserId"),
  activatedAt: timestamp("activatedAt"),
  statusReason: varchar("statusReason", { length: 255 }),
  statusChangedAt: timestamp("statusChangedAt"),
  /** Rider registration details (filled by the rider through the registration link, or by the owner). */
  photoUrl: varchar("photoUrl", { length: 300 }),
  vehicleType: mysqlEnum("vehicleType", VEHICLE_TYPES),
  licenceNumber: varchar("licenceNumber", { length: 40 }),
  vehicleNumber: varchar("vehicleNumber", { length: 20 }),
  address: varchar("address", { length: 500 }),
  emergencyContactName: varchar("emergencyContactName", { length: 120 }),
  emergencyContactPhone: varchar("emergencyContactPhone", { length: 32 }),
  registrationSource: mysqlEnum("registrationSource", ["admin", "link"]).default("admin").notNull(),
  reviewedByUserId: int("reviewedByUserId"),
  reviewedAt: timestamp("reviewedAt"),
  /** Duty ON = available for new orders. */
  onDuty: boolean("onDuty").default(false).notNull(),
  dutyChangedAt: timestamp("dutyChangedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Every time the owner gives an order to a delivery boy, moves it to another one, or takes it back. */
export const deliveryAssignments = mysqlTable("deliveryAssignments", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull(),
  deliveryUserId: int("deliveryUserId"),
  previousDeliveryUserId: int("previousDeliveryUserId"),
  assignedByUserId: int("assignedByUserId").notNull(),
  action: mysqlEnum("action", ["assigned", "reassigned", "unassigned"]).notNull(),
  reason: varchar("reason", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Security record: logins, account status changes, assignments and delivery steps. Rows are never edited. */
export const auditLogs = mysqlTable("auditLogs", {
  id: int("id").autoincrement().primaryKey(),
  actorUserId: int("actorUserId"),
  actorRole: varchar("actorRole", { length: 32 }),
  action: varchar("action", { length: 64 }).notNull(),
  targetUserId: int("targetUserId"),
  orderId: int("orderId"),
  details: text("details"),
  ipAddress: varchar("ipAddress", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type DeliveryPartner = typeof deliveryPartners.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
/**
 * Live location of a delivery boy, shared from his phone while he has an order out for delivery.
 * One row per delivery boy (overwritten each time). Shown only to customers whose order he is carrying.
 */
export const deliveryLocations = mysqlTable("deliveryLocations", {
  userId: int("userId").primaryKey(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }).notNull(),
  longitude: decimal("longitude", { precision: 10, scale: 7 }).notNull(),
  accuracyMeters: int("accuracyMeters"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
/** Rider registration links the owner shares on WhatsApp / SMS. */
export const riderInvites = mysqlTable("riderInvites", {
  id: int("id").autoincrement().primaryKey(),
  token: varchar("token", { length: 64 }).notNull().unique(),
  createdByUserId: int("createdByUserId").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  revokedAt: timestamp("revokedAt"),
  registrations: int("registrations").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Automatic assignment: each time an order is offered to a rider (Accept / Reject / timed out). */
export const deliveryOffers = mysqlTable("deliveryOffers", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull(),
  riderUserId: int("riderUserId").notNull(),
  status: mysqlEnum("status", ["offered", "accepted", "rejected", "expired", "cancelled"]).default("offered").notNull(),
  distanceMeters: int("distanceMeters"),
  offeredAt: timestamp("offeredAt").defaultNow().notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  respondedAt: timestamp("respondedAt"),
}, table => ({ orderStatusIdx: index("deliveryOffers_order_status_idx").on(table.orderId, table.status), riderStatusIdx: index("deliveryOffers_rider_status_idx").on(table.riderUserId, table.status) }));
/** Browsers that allowed push notifications (Firebase Cloud Messaging tokens). */
export const deviceTokens = mysqlTable("deviceTokens", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  token: text("token").notNull(),
  /** SHA-256 of the token: tokens are too long for a unique index. */
  tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => [index("deviceTokens_userId_idx").on(table.userId)]);

/** History of "market open" / "market closed" notifications. */
export const marketNotifications = mysqlTable("marketNotifications", {
  id: int("id").autoincrement().primaryKey(),
  event: mysqlEnum("event", ["open", "closed"]).notNull(),
  trigger: mysqlEnum("triggeredBy", ["schedule", "manual"]).notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  body: text("body").notNull(),
  status: mysqlEnum("status", ["sending", "sent", "partial", "failed", "not_configured"]).notNull(),
  recipientCount: int("recipientCount").default(0).notNull(),
  deviceCount: int("deviceCount").default(0).notNull(),
  sentCount: int("sentCount").default(0).notNull(),
  failedCount: int("failedCount").default(0).notNull(),
  error: varchar("error", { length: 255 }),
  createdByUserId: int("createdByUserId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** One Shop Owner KYC application per account and per mobile number. Personal details are encrypted. */
export const shopKycApplications = mysqlTable("shopKycApplications", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  phone: varchar("phone", { length: 32 }).notNull().unique(),
  status: mysqlEnum("status", KYC_STATUSES).default("mobile_verified").notNull(),
  /** Encrypted JSON. */
  ownerDetails: text("ownerDetails"),
  /** JSON (needed to decide which documents apply). */
  shopDetails: text("shopDetails"),
  /** Encrypted JSON. */
  bankDetails: text("bankDetails"),
  consentVersion: varchar("consentVersion", { length: 16 }).notNull(),
  consentAt: timestamp("consentAt").defaultNow().notNull(),
  addressVerified: boolean("addressVerified").default(false).notNull(),
  statusReason: varchar("statusReason", { length: 500 }),
  shopId: int("shopId"),
  submittedAt: timestamp("submittedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Every uploaded version is kept. Contents are encrypted and never served from /api/media. */
export const shopKycDocuments = mysqlTable("shopKycDocuments", {
  id: int("id").autoincrement().primaryKey(),
  applicationId: int("applicationId").notNull(),
  docType: mysqlEnum("docType", DOC_TYPES).notNull(),
  fileName: varchar("fileName", { length: 160 }).notNull(),
  mimeType: varchar("mimeType", { length: 64 }).notNull(),
  sizeBytes: int("sizeBytes").notNull(),
  data: mediumBlob("data").notNull(),
  /** Encrypted. */
  docNumber: varchar("docNumber", { length: 255 }),
  expiryDate: varchar("expiryDate", { length: 10 }),
  status: mysqlEnum("status", ["pending", "approved", "rejected", "reupload_required", "superseded"]).default("pending").notNull(),
  rejectionReason: varchar("rejectionReason", { length: 500 }),
  reviewedByUserId: int("reviewedByUserId"),
  reviewedAt: timestamp("reviewedAt"),
  lastReminderDays: int("lastReminderDays"),
  uploadedAt: timestamp("uploadedAt").defaultNow().notNull(),
}, table => [index("shopKycDocuments_application_idx").on(table.applicationId)]);

/** Verification history: rows are only added. */
export const shopKycEvents = mysqlTable("shopKycEvents", {
  id: int("id").autoincrement().primaryKey(),
  applicationId: int("applicationId").notNull(),
  actorUserId: int("actorUserId"),
  action: varchar("action", { length: 64 }).notNull(),
  note: varchar("note", { length: 500 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, table => [index("shopKycEvents_application_idx").on(table.applicationId)]);
