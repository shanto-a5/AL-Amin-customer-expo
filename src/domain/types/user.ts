import type { BaseEntity } from './entity';

export type Role = 'user' | 'admin';

export type TransactionType = 'FLEXILOAD' | 'OFFER_PURCHASE' | 'ADD_MONEY';
export type TransactionStatus = 'PENDING' | 'PENDING_DEBIT' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type TelecomOperator = 'GP' | 'ROBI' | 'BL' | 'AIRTEL' | 'TELETALK' | 'STC' | 'MOBILY' | 'ZAIN' | (string & {});
export type PaymentGatewayType = 'BKASH' | 'NAGAD' | 'BANK' | 'WALLET';
export type OfferCategory = 'INTERNET' | 'COMBO' | 'MINUTES' | 'SMS' | 'DRIVE' | 'SPECIAL';

export interface OperatorDto {
  id: string;
  code: string;
  name: string;
  region: string;
  logoUrl?: string | null;
  brandColor: string;
  prefixes: string[];
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface OfferDto {
  id: string;
  operator: string;
  operatorCode: string;
  title: string;
  category: OfferCategory;
  price: number;
  regularPrice?: number | null;
  dataAllowance?: string;
  socialData?: string;
  minutesAllowance?: string;
  smsAllowance?: string;
  validityValue?: number;
  validityUnit?: 'HOURS' | 'DAYS' | 'WEEKS' | 'MONTHS' | 'YEARS' | 'UNLIMITED';
  validityLabel?: string;
  validity: string;
  badge?: string;
  description?: string;
  expiresAt?: string | null;
  dataMb?: number;
  minutes?: number;
  isActive: boolean;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionDto {
  id: string;
  trxId: string;
  extRefNum?: string | null;
  userId: string;
  user?: {
    id: string;
    name: string;
    phone: string;
    customerId: string;
    avatarUrl?: string;
  };
  type: TransactionType;
  operator: string;
  operatorCode?: string;
  operatorName?: string | null;
  operatorRegion?: string | null;
  offerTitle?: string | null;
  offerCategory?: string | null;
  offerSpecs?: {
    dataAllowance?: string;
    socialData?: string;
    minutesAllowance?: string;
    smsAllowance?: string;
    validityLabel?: string;
  } | null;
  validityLabel?: string | null;
  paymentGateway: PaymentGatewayType;
  targetPhone: string;
  offerId: string | null;
  amount: number;
  status: TransactionStatus;
  scheduledReleaseAt: string | null;
  /** Deadline for the manual admin fulfilment window (never auto-settles). */
  expiresAt?: string | null;
  completedAt?: string | null;
  metadata: {
    offerTitle?: string | null;
    balanceBefore?: number | null;
    balanceAfter?: number | null;
    [key: string]: unknown;
  };
  createdAt: string;
  updatedAt: string;
}

export interface User extends BaseEntity {
  customerId: string;
  name: string;
  nid: string;
  email: string;
  phone: string;
  passwordHash: string;
  passwordSalt: string;
  avatar: string;
  avatarUrl: string;
  balance: number;
  pendingDebit?: number;
  pinLockedUntil?: string | null;
  pendingAddMoney?: TransactionDto[];
  roles: Role[];
}

export interface Session extends BaseEntity {
  userId: string;
  token: string;
  expiresAt: string;
}

export type NotificationType =
  | 'system'
  | 'info'
  | 'warning'
  | 'alert'
  | 'security'
  | 'account';

export interface AppNotification extends BaseEntity {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  read: boolean;
  data?: Record<string, string>;
}
