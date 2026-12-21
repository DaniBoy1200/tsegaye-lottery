# Security Specification — Ethio Car Lottery

## 1. Data Invariants
1. **Three-Tier Role Separation (Customer / Company / Admin)**:
   - **Admin**: Verified primary admin (`danielaklilu35@gmail.com`) or delegated UIDs in `/admins/{uid}` have full access to `/lotteries`, `/winners`, `/auditLogs`, `/contactMessages`, `/admins`, `/companies`, and `/ticketOrders`.
   - **Company (Lottery Operator)**: Verified UIDs in `/companies/{uid}` may manage their assigned car lotteries (`operatorEmail == request.auth.token.email`), update ticket order statuses for their assigned lotteries, and execute draws (creating `/winners` and `/auditLogs`), but CANNOT access `/admins`, `/companies` management, or `/contactMessages`.
   - **Customer**: Publicly reads `/lotteries`, `/winners`, and `/auditLogs`, may create their own `/ticketOrders/{orderId}` (`userId == request.auth.uid`), and may submit `/contactMessages/{id}`.
2. **Per-Ticket Service Fee Integrity**: Every `/ticketOrders` document strictly enforces `serviceFeeEtb == ticketNumbers.size() * 10` and `totalPaidEtb == (ticketPriceEtb * ticketNumbers.size()) + serviceFeeEtb`.
3. **PII Isolation & Query Enforcement**: `allow list` on `/ticketOrders` uses zero `get()`/`exists()` reads, checking `isPrimaryAdmin()`, `resource.data.operatorEmail == request.auth.token.email`, or `resource.data.userId == request.auth.uid`.
4. **Server Timestamps & Strict Keys**: Every write validates exact required/allowed fields (`hasAll` + `hasOnly`), `isValidId()`, `.size()` limits, and `request.time`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Email Spoof Escalation**: `email: "danielaklilu35@gmail.com"` with `email_verified: false`.
2. **Self-Assigned Admin**: Non-admin writing `/admins/{uid}`.
3. **Self-Assigned Company Operator**: Non-admin writing `/companies/{uid}`.
4. **Company Operator Accessing Admin Controls**: Company operator writing `/admins/{uid}` or reading `/contactMessages`.
5. **Company Operator Mutating Unassigned Lottery**: Company operator editing a lottery whose `operatorEmail` belongs to another operator.
6. **Per-Ticket Service Fee Bypass**: Creating a 5-ticket order with `serviceFeeEtb: 10` instead of `50`.
7. **Shadow Field Injection**: Adding an unlisted field to `/lotteries` or `/ticketOrders`.
8. **Cross-User Order Forgery**: User `u1` creating `/ticketOrders/ord-1` with `userId: "u2"`.
9. **Unbounded Ticket Array**: Creating `/ticketOrders` with >10 ticket numbers.
10. **PII Blanket Read on Contact Messages**: Customer or Company operator reading `/contactMessages`.
11. **Path ID Poisoning**: Using invalid characters or >128 char IDs.
12. **Client Timestamp Forgery**: Providing a client-fabricated `createdAt` timestamp instead of `request.time`.
