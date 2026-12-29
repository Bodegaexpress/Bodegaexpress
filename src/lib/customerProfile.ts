import { BLUEPRINT_LIMITS, type PaymentMethod } from '../types';

export const CHECKOUT_DRAFT_KEY = 'bx_checkout_draft_v1';
export const SAVED_PROFILE_PREFIX = 'bx_customer_profile_v1_';
export const GUEST_PROFILE_KEY = `${SAVED_PROFILE_PREFIX}guest`;
export const ONBOARDING_DONE_KEY = 'bx_onboarding_done_v1';

export interface CheckoutDraft {
  customerName?: string;
  customerPhone?: string;
  customerSector?: string;
  customerAddress?: string;
  customerCoords?: string;
  initialChatMessage?: string;
  customerNotes?: string;
  paymentMethod?: PaymentMethod;
}

export interface SavedCustomerProfile {
  customerName: string;
  customerPhone: string;
  customerSector: string;
  customerAddress: string;
  customerCoords: string;
  paymentMethod?: PaymentMethod;
}

export function readCheckoutDraft(): CheckoutDraft {
  try {
    const raw = localStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CheckoutDraft) : {};
  } catch {
    return {};
  }
}

export function writeCheckoutDraft(draft: CheckoutDraft): void {
  try {
    localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

function parseProfileFromKey(key: string): SavedCustomerProfile | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCustomerProfile>;
    if (
      parsed &&
      typeof parsed.customerName === 'string' &&
      typeof parsed.customerPhone === 'string' &&
      typeof parsed.customerSector === 'string' &&
      typeof parsed.customerAddress === 'string'
    ) {
      return {
        customerName: parsed.customerName,
        customerPhone: parsed.customerPhone,
        customerSector: parsed.customerSector,
        customerAddress: parsed.customerAddress,
        customerCoords: typeof parsed.customerCoords === 'string' ? parsed.customerCoords : '',
        paymentMethod: parsed.paymentMethod,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function readSavedProfile(uid?: string | null): SavedCustomerProfile | null {
  if (!uid) return null;
  return parseProfileFromKey(`${SAVED_PROFILE_PREFIX}${uid}`);
}

export function readGuestProfile(): SavedCustomerProfile | null {
  return parseProfileFromKey(GUEST_PROFILE_KEY);
}

export function writeSavedProfile(uid: string, profile: SavedCustomerProfile): void {
  try {
    localStorage.setItem(`${SAVED_PROFILE_PREFIX}${uid}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function writeGuestProfile(profile: SavedCustomerProfile): void {
  try {
    localStorage.setItem(GUEST_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function isCompleteSavedProfile(
  profile: SavedCustomerProfile | null,
): profile is SavedCustomerProfile {
  return Boolean(
    profile &&
      profile.customerName.trim().length >= BLUEPRINT_LIMITS.NAME_MIN &&
      profile.customerPhone.trim().length >= BLUEPRINT_LIMITS.PHONE_MIN &&
      profile.customerSector.trim().length >= BLUEPRINT_LIMITS.SECTOR_MIN &&
      profile.customerAddress.trim().length >= BLUEPRINT_LIMITS.ADDRESS_MIN,
  );
}

export function saveOnboardingProfile(
  profile: SavedCustomerProfile,
  uid?: string | null,
): void {
  writeGuestProfile(profile);
  if (uid) {
    writeSavedProfile(uid, profile);
  }
  const existingDraft = readCheckoutDraft();
  writeCheckoutDraft({
    ...existingDraft,
    customerName: profile.customerName,
    customerPhone: profile.customerPhone,
    customerSector: profile.customerSector,
    customerAddress: profile.customerAddress,
    customerCoords: profile.customerCoords,
    paymentMethod: profile.paymentMethod || existingDraft.paymentMethod,
  });
}

export function isOnboardingCompleted(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    localStorage.setItem(ONBOARDING_DONE_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }
}
