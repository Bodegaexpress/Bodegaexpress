# Security Specification & Threat Model — BarrioMoto

## 1. Data Invariants
1. **Store Integrity**: Every product and order MUST reference an existing `/stores/{storeId}` document (`exists(...)`).
2. **PII Isolation**: Merchant phone numbers and emails reside strictly in `/stores/{storeId}/private/contact`, never in the public `/stores/{storeId}` document. Customer delivery address and phone reside in `/orders/{orderId}` and are readable only by the order's `customerId`, the fleet admin (`montrene2023@gmail.com` or `/admins/{uid}`), or the store's assigned merchant (`merchantUid` / verified `merchantEmail` in `private/contact`).
3. **Identity & Immutability**:
   - Customers can ONLY create orders where `customerId == request.auth.uid`, `status == 'new'`, `createdAt == request.time`, and `updatedAt == request.time`.
   - `customerId`, `storeId`, `orderCode`, `createdAt`, `itemsSubtotal`, `deliveryFee`, `totalAmount` are immutable after order creation.
4. **Action-Based Updates & Terminal State Locking**:
   - Once an order reaches `delivered` or `cancelled`, non-admins cannot modify it.
   - Merchants can ONLY transition `status` (`new` -> `preparing` -> `ready`) and `updatedAt`.
   - Customers can ONLY cancel their own order while `status == 'new'` (`status` -> `'cancelled'`, `updatedAt`).
   - Fleet Admins can manage stores, products, merchant contacts, and advance/correct order delivery states.
5. **No Unbounded Arrays or Ghost Fields**:
   - Every `create` requires `keys().hasAll(...) && keys().hasOnly(...)`.
   - Every `update` requires `affectedKeys().hasOnly(...)` per action branch and wraps the entire update in `isValid[Entity](incoming())`.
   - `items` array on `Order` is bounded to `1 <= items.size() <= 40` and verified at index `0` (`items[0] is map`).
   - All document IDs are guarded by `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Attack Payloads (Must All Fail with PERMISSION_DENIED)
1. **Shadow Field Injection on Order Create**: Payload includes valid order fields plus `"isPaid": true` or `"discount": 999`. Rejected by `hasOnly(...)`.
2. **Identity Spoofing on Order Create**: Authenticated as `userA`, sets `"customerId": "userB"`. Rejected by `incoming().customerId == request.auth.uid`.
3. **Status Shortcutting on Order Create**: Customer creates order with `"status": "delivered"`. Rejected by `incoming().status == 'new'`.
4. **Client Timestamp Forgery**: Payload supplies `"createdAt"` as an old ISO string or custom Timestamp != `request.time`. Rejected by `incoming().createdAt == request.time`.
5. **Orphaned Order / Product**: Creating an order or product with `"storeId": "nonexistent_store"`. Rejected by `exists(/databases/$(database)/documents/stores/$(incoming().storeId))`.
6. **ID Poisoning**: Document ID of length 1500 or containing `/` or `$` characters. Rejected by `isValidId(id)`.
7. **Privilege Escalation**: Non-admin attempts to write to `/admins/{uid}` or create a `/stores/{storeId}` document. Rejected by `isAdmin()`.
8. **PII Scraping (Private Contact)**: Unauthenticated user or customer reads `/stores/{storeId}/private/contact`. Rejected by PII gate (`isAdmin()` or matching verified `merchantEmail`).
9. **PII Scraping (Orders List)**: Customer A queries `/orders` without `where('customerId', '==', uid)` or tries to list Customer B's orders. Rejected by `allow list` checking `resource.data.customerId == request.auth.uid`.
10. **Terminal State Tampering**: Customer or merchant attempts to mutate an order whose `existing().status == 'delivered'`. Rejected by terminal state lock.
11. **Value Poisoning on Update**: Merchant updates `status` to a 500-char string or non-enum `"hacked"`. Rejected by `isValidOrder(incoming())` wrapping the update.
12. **Unverified Email Spoofing**: Request where `request.auth.token.email == 'montrene2023@gmail.com'` but `request.auth.token.email_verified == false`. Rejected by `isVerified()` (`request.auth.token.email_verified == true`).
