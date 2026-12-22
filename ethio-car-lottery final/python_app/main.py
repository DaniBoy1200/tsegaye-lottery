from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import random
import re
import secrets
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, AsyncGenerator, Literal

from dotenv import load_dotenv
from fastapi import BackgroundTasks, Cookie, FastAPI, Form, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field, ValidationError
from starlette.datastructures import UploadFile

from app.lottery_engine import (
    draw_digit_by_digit_winners,
    get_eligible_registered_tickets,
    pick_unregistered_combination,
)
from app.store import (
    DEFAULT_LOTTERY_TERMS,
    ETHIOPIAN_REGIONS,
    HERO_BANNER_IMAGE,
    MAX_PARTICIPANTS_PER_LOTTERY,
    MAX_PICK_DIGIT,
    MIN_PICK_DIGIT,
    PENDING_HOLD_TTL_SECONDS,
    PRIMARY_ADMIN_EMAIL,
    SERVICE_FEE_PER_TICKET_ETB,
    SHOWROOM_IMAGE_PRESETS,
    TICKET_GRID_MAX,
    TOTAL_POSSIBLE_COMBINATIONS,
    DataStore,
    append_customer_message,
    append_operator_audit_log,
    append_operator_notification,
    build_financial_summaries,
    build_members_by_lottery,
    build_verified_participants,
    cleanup_expired_pending_orders,
    compute_grid_sold_ticket_numbers,
    display_combination,
    escape_csv_cell,
    format_combination,
    format_eat_draw_display,
    format_ticket_number3,
    get_blocked_draw_combinations,
    get_lottery_registered_tickets,
    get_lottery_service_fee_etb,
    get_pending_combinations,
    get_pending_ticket_numbers,
    get_taken_combinations,
    get_taken_ticket_numbers,
    is_duplicate_active_transaction_ref,
    is_paid_order,
    is_payment_collected_order,
    is_pending_order,
    mask_public_name,
    mask_phone_number,
    normalize_ethio_phone,
    normalize_phone_key,
    normalize_transaction_ref,
    parse_ticket_number_001_to_2000,
    resolve_operator_notifications_for_order,
)
from app.translations import LANG_COOKIE_NAME, LANG_OPTIONS, Language, TRANSLATIONS, format_currency
from app.winner_engine import (
    record_digit_by_digit_draw,
    record_one_spin_winner,
    verify_combination_against_pool,
)

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
SESSION_COOKIE_NAME = "ethio_portal_session"
CUSTOMER_SESSION_COOKIE = "tsegaye_customer_session"
CUSTOMER_SESSION_TTL_SEC = 7 * 24 * 60 * 60
SESSION_SECRET = os.getenv("SESSION_SECRET", "").strip() or secrets.token_hex(32)
OTP_SIGNING_SECRET = os.getenv("OTP_SIGNING_SECRET", "").strip() or SESSION_SECRET
APP_ENV = os.getenv("APP_ENV", "development").strip().lower() or "development"
PORTAL_PASSCODE = os.getenv("PORTAL_PASSCODE", "").strip()
if not PORTAL_PASSCODE and APP_ENV in {"development", "test"}:
    PORTAL_PASSCODE = "ethio2026"

# Telebirr H5 Web Checkout & +251 SMS Gateway config (server-side only)
TELEBIRR_SANDBOX_MODE = os.getenv("TELEBIRR_SANDBOX_MODE", "true").strip().lower() != "false"
TELEBIRR_BASE_URL = os.getenv("TELEBIRR_BASE_URL", "https://developerportal.ethiotelebirr.et:38443/apiaccess/payment/gateway").strip()
TELEBIRR_FABRIC_APP_ID = os.getenv("TELEBIRR_FABRIC_APP_ID", "").strip()
TELEBIRR_APP_SECRET = os.getenv("TELEBIRR_APP_SECRET", "").strip()
TELEBIRR_MERCHANT_APP_ID = os.getenv("TELEBIRR_MERCHANT_APP_ID", "").strip()
TELEBIRR_MERCHANT_CODE = os.getenv("TELEBIRR_MERCHANT_CODE", "").strip()
TELEBIRR_PRIVATE_KEY = os.getenv("TELEBIRR_PRIVATE_KEY", "").strip()
TELEBIRR_WEBHOOK_SECRET = os.getenv("TELEBIRR_WEBHOOK_SECRET", "").strip()
ETHIO_SMS_GATEWAY_URL = os.getenv("ETHIO_SMS_GATEWAY_URL", "").strip()
ETHIO_SMS_API_KEY = os.getenv("ETHIO_SMS_API_KEY", "").strip()
ETHIO_SMS_SENDER_ID = os.getenv("ETHIO_SMS_SENDER_ID", "TsegayeCarLottery").strip()

# Receiving payment account details displayed in Step 2 (Manual Transfer + Receipt Upload)
TELEBIRR_MERCHANT_PHONE = os.getenv("TELEBIRR_MERCHANT_PHONE", "+251 911 204 800").strip()
TELEBIRR_RECIPIENT_NAME = os.getenv("TELEBIRR_RECIPIENT_NAME", "Tsegaye Car Lottery").strip()
CBE_ACCOUNT_NUMBER = os.getenv("CBE_ACCOUNT_NUMBER", "1000482910457").strip()
CBE_RECIPIENT_NAME = os.getenv("CBE_RECIPIENT_NAME", "Tsegaye Car Lottery").strip()

RECEIPTS_DIR = (BASE_DIR / "uploads" / "receipts").resolve()
MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024
RECEIPT_FILENAME_RE = re.compile(r"^receipt-[a-f0-9-]+\.(png|jpg|jpeg)$", re.IGNORECASE)
CAR_IMAGES_DIR = (BASE_DIR / "uploads" / "cars").resolve()
MAX_CAR_IMAGE_SIZE_BYTES = 10 * 1024 * 1024

ORDER_TX_LOCK = threading.Lock()
NOTIFICATION_DISPATCH_LOCK = threading.Lock()
REG_TOKEN_TTL_SECONDS = 3600
NOTIFICATION_SCHEDULER_TASK: asyncio.Task[None] | None = None

SECTION_ALIASES = {
    "draw-rules": "rules",
}

VALID_SECTIONS = {
    "lotteries",
    "how-it-works",
    "rules",
    "winners",
    "live-draw",
    "dashboard",
    "faq",
    "contact",
}


@asynccontextmanager
async def notification_lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    global NOTIFICATION_SCHEDULER_TASK
    _recover_interrupted_admin_notifications()
    if NOTIFICATION_SCHEDULER_TASK is None or NOTIFICATION_SCHEDULER_TASK.done():
        NOTIFICATION_SCHEDULER_TASK = asyncio.create_task(_admin_notification_scheduler_loop())
    try:
        yield
    finally:
        if NOTIFICATION_SCHEDULER_TASK and not NOTIFICATION_SCHEDULER_TASK.done():
            NOTIFICATION_SCHEDULER_TASK.cancel()
            try:
                await NOTIFICATION_SCHEDULER_TASK
            except asyncio.CancelledError:
                pass
        NOTIFICATION_SCHEDULER_TASK = None


app = FastAPI(title="Tsegaye Car Lottery", version="1.0.0", lifespan=notification_lifespan)
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
CAR_IMAGES_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads/cars", StaticFiles(directory=str(CAR_IMAGES_DIR)), name="car_images")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))
store = DataStore()


def _is_telebirr_sandbox_effective() -> bool:
    has_live_creds = bool(
        TELEBIRR_FABRIC_APP_ID and TELEBIRR_APP_SECRET and TELEBIRR_MERCHANT_APP_ID and TELEBIRR_MERCHANT_CODE
    )
    return TELEBIRR_SANDBOX_MODE or not has_live_creds


def _build_telebirr_checkout_url(order_id: str, prepay_id: str, lang: str) -> str:
    if not _is_telebirr_sandbox_effective():
        base = TELEBIRR_BASE_URL.rstrip("/")
        return f"{base}/h5/pay?prepay_id={prepay_id}&merch_order_id={order_id}&app_id={TELEBIRR_MERCHANT_APP_ID}"
    return f"/telebirr/checkout/{order_id}?lang={lang}"


def _verify_telebirr_webhook_signature(request: Request, raw_body: bytes, payload_dict: dict[str, Any]) -> bool:
    sig = (
        request.headers.get("x-telebirr-signature")
        or request.headers.get("X-Telebirr-Signature")
        or str(payload_dict.get("sign") or "")
    ).strip()
    if _is_telebirr_sandbox_effective():
        if not TELEBIRR_WEBHOOK_SECRET or not sig:
            return True
    elif not TELEBIRR_WEBHOOK_SECRET or not sig:
        return False

    expected = hmac.new(
        TELEBIRR_WEBHOOK_SECRET.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig.lower(), expected.lower())


def _dispatch_ethio_sms_receipt(order: dict[str, Any]) -> dict[str, Any]:
    phone = normalize_ethio_phone(str(order.get("phoneNumber", "")))
    ticket_ids = list(order.get("ticketIds") or [])
    combos = [display_combination(c) for c in (order.get("ticketNumbers") or [])]
    telebirr_ref = str(order.get("telebirrRef", ""))
    car_name = str(order.get("carName", ""))
    total_paid = int(order.get("totalPaidEtb", 0))
    message_text = (
        f"Tsegaye Car Lottery: Payment PAID via Telebirr ({telebirr_ref}). "
        f"Ticket ID(s): {', '.join(ticket_ids)} | "
        f"Numbers: {', '.join(combos)} | "
        f"Vehicle: {car_name} | Paid: {total_paid:,} ETB."
    )

    provider = "SANDBOX_SMS_GATEWAY" if _is_telebirr_sandbox_effective() else "ETHIO_SMS_GATEWAY"
    delivery_status = "DELIVERED"

    if ETHIO_SMS_GATEWAY_URL and ETHIO_SMS_API_KEY:
        try:
            body_bytes = json.dumps(
                {
                    "to": phone.replace(" ", ""),
                    "sender_id": ETHIO_SMS_SENDER_ID,
                    "message": message_text,
                }
            ).encode("utf-8")
            req = urllib.request.Request(
                ETHIO_SMS_GATEWAY_URL,
                data=body_bytes,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {ETHIO_SMS_API_KEY}",
                },
            )
            with urllib.request.urlopen(req, timeout=4) as resp:
                if 200 <= resp.status < 300:
                    provider = "ETHIO_SMS_GATEWAY"
        except Exception:
            provider = "ETHIO_SMS_GATEWAY_FALLBACK"

    return {
        "id": f"SMS-{int(time.time() * 1000) % 10000000}",
        "orderId": order["id"],
        "lotteryId": order["lotteryId"],
        "carName": car_name,
        "participantName": order.get("participantName", ""),
        "phoneNumber": phone,
        "maskedPhone": order.get("maskedPhone") or mask_phone_number(phone),
        "ticketIds": ticket_ids,
        "combinations": combos,
        "telebirrRef": telebirr_ref,
        "amountPaidEtb": total_paid,
        "message": message_text,
        "provider": provider,
        "status": delivery_status,
        "sentAt": datetime.now().strftime("%b %d, %Y · %H:%M"),
    }


def _sign_session(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii")
    sig = hmac.new(SESSION_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_session(token: str | None) -> dict[str, Any] | None:
    if not token or "." not in token:
        return None
    b64, sig = token.rsplit(".", 1)
    expected = hmac.new(SESSION_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(b64.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict) or data.get("exp", 0) < time.time():
        return None
    return data


def _hash_operator_password(password: str) -> str:
    try:
        import bcrypt
        return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(10)).decode("utf-8")
    except Exception:
        salt = secrets.token_hex(16)
        derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1).hex()
        return f"scrypt:{salt}:{derived}"


def _verify_operator_password(password: str, stored_hash: str) -> bool:
    if not stored_hash or not password:
        return False
    if stored_hash.startswith("scrypt:"):
        parts = stored_hash.split(":")
        if len(parts) == 3:
            _, salt, hash_hex = parts
            computed = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1).hex()
            return hmac.compare_digest(computed, hash_hex)
    try:
        import bcrypt
        if stored_hash.startswith("$2"):
            return bcrypt.checkpw(password.encode("utf-8"), stored_hash.encode("utf-8"))
    except Exception:
        pass
    return False


def _resolve_lang(request: Request, lang_cookie: str | None) -> Language:
    q = (request.query_params.get("lang") or "").lower()
    if q in ("en", "am", "om"):
        return q  # type: ignore[return-value]
    if lang_cookie in ("en", "am", "om"):
        return lang_cookie  # type: ignore[return-value]
    return "en"


def _sanitize_prize(prize: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in prize.items() if k != "phoneNumber"}


def _sanitize_prizes(prizes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [_sanitize_prize(p) for p in prizes]


def _get_user_roles(email: str, db: dict[str, Any]) -> tuple[bool, bool]:
    norm = email.strip().lower()
    is_primary = norm == PRIMARY_ADMIN_EMAIL
    is_delegated = any(a.get("email", "").strip().lower() == norm for a in db.get("admins", []))
    is_admin = is_primary or is_delegated
    is_company = any(op.get("email", "").strip().lower() == norm for op in db.get("operators", [])) or any(
        app.get("email", "").strip().lower() == norm and app.get("status") == "approved"
        for app in db.get("operator_applications", [])
    )
    return is_admin, is_company


def _current_staff_user(request: Request, db: dict[str, Any]) -> dict[str, Any] | None:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    session = _verify_session(token)
    if not session:
        return None
    email = str(session.get("email", "")).strip().lower()
    if not email:
        return None
    is_admin, is_company = _get_user_roles(email, db)
    if not is_admin and not is_company:
        return None
    return {
        "email": email,
        "is_admin": is_admin,
        "is_company": is_company,
    }


def _to_local_datetime_input(iso: str) -> str:
    match = re.match(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})", iso or "")
    if match:
        return match.group(1)
    return "2026-12-25T18:00"


def _get_receiving_accounts() -> dict[str, dict[str, str]]:
    return {
        "telebirr": {
            "phone": TELEBIRR_MERCHANT_PHONE,
            "recipientName": TELEBIRR_RECIPIENT_NAME,
        },
        "cbe": {
            "accountNumber": CBE_ACCOUNT_NUMBER,
            "recipientName": CBE_RECIPIENT_NAME,
        },
    }


def _inspect_receipt_magic_bytes(data: bytes) -> tuple[str, str] | None:
    if not data or len(data) < 4 or len(data) > MAX_RECEIPT_SIZE_BYTES:
        return None
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return (".png", "image/png")
    if data[:3] == b"\xff\xd8\xff":
        return (".jpg", "image/jpeg")
    return None


async def _store_car_image(upload: UploadFile) -> str:
    image_data = await upload.read(MAX_CAR_IMAGE_SIZE_BYTES + 1)
    if len(image_data) > MAX_CAR_IMAGE_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="Vehicle image must be 10MB or smaller.")

    detected = _inspect_receipt_magic_bytes(image_data)
    if not detected:
        raise HTTPException(status_code=400, detail="Vehicle image must be a valid PNG or JPG/JPEG file.")

    extension, _ = detected
    filename = f"car-{uuid.uuid4()}{extension}"
    destination = (CAR_IMAGES_DIR / filename).resolve()
    if destination.parent != CAR_IMAGES_DIR:
        raise HTTPException(status_code=500, detail="Failed to store vehicle image safely.")
    destination.write_bytes(image_data)
    return f"/uploads/cars/{filename}"


def _sanitize_original_filename(raw_name: str | None) -> str:
    base = Path(str(raw_name or "receipt.png")).name
    cleaned = re.sub(r"[^\w.\- ]+", "_", base).strip()
    return (cleaned or "receipt.png")[:120]


# Primary ticket grid operates directly on 0001-2000 identifiers.


def _parse_string_array_field(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    if isinstance(raw, str):
        trimmed = raw.strip()
        if not trimmed:
            return []
        if trimmed.startswith("["):
            try:
                parsed = json.loads(trimmed)
                if isinstance(parsed, list):
                    return [str(x).strip() for x in parsed if str(x).strip()]
            except Exception:
                return []
        return [x.strip() for x in trimmed.split(",") if x.strip()]
    return []


def _template_globals(lang: Language) -> dict[str, Any]:
    return {
        "lang": lang,
        "lang_options": LANG_OPTIONS,
        "t": TRANSLATIONS[lang],
        "format_currency": lambda amt: format_currency(amt, lang),
        "display_combination": display_combination,
        "format_ticket_number3": format_ticket_number3,
        "service_fee_per_ticket": SERVICE_FEE_PER_TICKET_ETB,
        "max_participants_cap": MAX_PARTICIPANTS_PER_LOTTERY,
        "total_combinations": TOTAL_POSSIBLE_COMBINATIONS,
        "hero_banner_image": HERO_BANNER_IMAGE,
        "image_presets": SHOWROOM_IMAGE_PRESETS,
        "primary_admin_email": PRIMARY_ADMIN_EMAIL,
        "receiving_accounts": _get_receiving_accounts(),
        "default_lottery_terms": DEFAULT_LOTTERY_TERMS,
        "ethiopian_regions": ETHIOPIAN_REGIONS,
        "mask_public_name": mask_public_name,
    }


def _build_taken_combinations_map(db: dict[str, Any]) -> dict[str, list[str]]:
    return {
        l["id"]: sorted(get_taken_combinations(db, l["id"]))
        for l in db.get("lotteries", [])
    }


def _build_pending_combinations_map(db: dict[str, Any]) -> dict[str, list[str]]:
    return {
        l["id"]: sorted(get_pending_combinations(db, l["id"]))
        for l in db.get("lotteries", [])
    }


def _build_taken_ticket_numbers_map(db: dict[str, Any]) -> dict[str, list[str]]:
    return {
        l["id"]: sorted(get_taken_ticket_numbers(db, l["id"]))
        for l in db.get("lotteries", [])
    }


def _build_pending_ticket_numbers_map(db: dict[str, Any]) -> dict[str, list[str]]:
    return {
        l["id"]: sorted(get_pending_ticket_numbers(db, l["id"]))
        for l in db.get("lotteries", [])
    }


def _build_official_published_winners(db: dict[str, Any]) -> list[dict[str, Any]]:
    official_ticket_ids: set[str] = set()
    published_lottery_ids: set[str] = set()

    for lottery in db.get("lotteries", []):
        if lottery.get("status") == "drawn":
            published_lottery_ids.add(str(lottery.get("id") or ""))

    latest_draw = db.get("latest_draw") or {}
    if latest_draw.get("lotteryId") in published_lottery_ids:
        for prize in latest_draw.get("prizeWinners", []) or []:
            ticket_id = str(prize.get("winningTicketId") or "")
            if ticket_id:
                official_ticket_ids.add(ticket_id)

    for prize in db.get("prizes", []) or []:
        if (
            str(prize.get("lotteryId") or "") in published_lottery_ids
            and prize.get("winningTicketId")
        ):
            official_ticket_ids.add(str(prize["winningTicketId"]))

    return [
        winner
        for winner in db.get("winners", []) or []
        if str(winner.get("winningTicketId") or "") in official_ticket_ids
        and winner.get("ticketNumber")
        and str(winner.get("auditRef") or "").strip()
    ]


def _all_taken_combinations(db: dict[str, Any]) -> set[str]:
    taken: set[str] = set()
    for lottery in db.get("lotteries", []):
        taken.update(get_blocked_draw_combinations(db, lottery["id"]))
    return taken


def _issue_registration_token(compact_phone: str) -> str:
    payload = {
        "phone": compact_phone,
        "exp": int(time.time()) + REG_TOKEN_TTL_SECONDS,
        "nonce": secrets.token_hex(8),
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii")
    sig = hmac.new(
        OTP_SIGNING_SECRET.encode("utf-8"),
        b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{b64}.{sig}"


def _verify_registration_token(token: str | None, compact_phone: str) -> bool:
    if not token or "." not in token:
        return False
    b64, sig = token.rsplit(".", 1)
    expected = hmac.new(
        OTP_SIGNING_SECRET.encode("utf-8"),
        b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return False
    try:
        data = json.loads(base64.urlsafe_b64decode(b64.encode("ascii")).decode("utf-8"))
    except Exception:
        return False
    if not isinstance(data, dict) or data.get("exp", 0) < time.time():
        return False
    return hmac.compare_digest(str(data.get("phone", "")), compact_phone)


def _upsert_registered_participant(
    db: dict[str, Any],
    clean_phone: str,
    compact_phone: str,
    participant_name: str = "",
    country: str = "",
    region: str = "",
) -> dict[str, Any]:
    participants = db.setdefault("participants", [])
    now_iso = datetime.now().isoformat(timespec="seconds")
    clean_name = participant_name.strip()[:120]
    clean_country = country.strip()[:80]
    clean_region = region.strip()[:80]
    existing = next((p for p in participants if p.get("compactPhone") == compact_phone), None)
    if existing:
        existing["phoneNumber"] = clean_phone
        existing["maskedPhone"] = mask_phone_number(clean_phone)
        existing["verified"] = True
        existing["updatedAt"] = now_iso
        if clean_name and len(clean_name) >= 2:
            existing["participantName"] = clean_name
        if clean_country:
            existing["country"] = clean_country
        if clean_region:
            existing["region"] = clean_region
        return existing

    record = {
        "id": f"USR-{secrets.token_hex(4).upper()}",
        "phoneNumber": clean_phone,
        "compactPhone": compact_phone,
        "maskedPhone": mask_phone_number(clean_phone),
        "participantName": clean_name,
        "country": clean_country,
        "region": clean_region,
        "verified": True,
        "registeredAt": now_iso,
        "updatedAt": now_iso,
    }
    participants.insert(0, record)
    return record


def _hash_pin(pin: str) -> str:
    salt_hex = secrets.token_hex(16)
    dk = hashlib.scrypt(pin.encode("utf-8"), salt=salt_hex.encode("utf-8"), n=16384, r=8, p=1, dklen=32)
    return f"{salt_hex}:{dk.hex()}"


def _verify_pin(pin: str, stored_hash: str) -> bool:
    parts = str(stored_hash or "").split(":", 1)
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return False
    try:
        dk = hashlib.scrypt(pin.encode("utf-8"), salt=parts[0].encode("utf-8"), n=16384, r=8, p=1, dklen=32)
        expected = bytes.fromhex(parts[1])
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _sign_customer_session(participant_id: str, compact_phone: str, session_version: int = 0) -> str:
    payload = {
        "sub": participant_id,
        "phone": compact_phone,
        "sv": session_version,
        "exp": int(time.time()) + CUSTOMER_SESSION_TTL_SEC,
        "nonce": secrets.token_hex(8),
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = base64.urlsafe_b64encode(
        hmac.new(
            OTP_SIGNING_SECRET.encode("utf-8"),
            f"cust:{b64}".encode("utf-8"),
            hashlib.sha256,
        ).digest()
    ).decode("ascii").rstrip("=")
    return f"{b64}.{sig}"


def _verify_customer_session_cookie(
    request: Request,
    db: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    raw = request.cookies.get(CUSTOMER_SESSION_COOKIE)
    if not raw or "." not in raw:
        return None
    b64, sig = raw.split(".", 1)
    if not b64 or not sig:
        return None
    expected_sig = base64.urlsafe_b64encode(
        hmac.new(
            OTP_SIGNING_SECRET.encode("utf-8"),
            f"cust:{b64}".encode("utf-8"),
            hashlib.sha256,
        ).digest()
    ).decode("ascii").rstrip("=")
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if not isinstance(data, dict):
            return None
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        sub = str(data.get("sub") or "")
        phone = str(data.get("phone") or "")
        session_version = int(data.get("sv", 0))
        if not sub or not phone:
            return None
    except Exception:
        return None

    session_db = db if db is not None else store.get_all()
    participant = next(
        (
            item
            for item in session_db.get("participants", [])
            if item.get("compactPhone") == phone or item.get("id") == sub
        ),
        None,
    )
    if not participant:
        return None
    if participant.get("disabledAt") or participant.get("disabled"):
        return None
    if not participant.get("pinHash"):
        return None
    try:
        if int(participant.get("sessionVersion", 0)) != session_version:
            return None
    except (TypeError, ValueError):
        return None
    return {"sub": sub, "phone": phone, "sessionVersion": session_version}


def _set_customer_session_cookie(response: Response, token: str) -> None:
    response.headers.append(
        "set-cookie",
        f"{CUSTOMER_SESSION_COOKIE}={token}; Path=/; Max-Age={CUSTOMER_SESSION_TTL_SEC}; HttpOnly; Secure; SameSite=None; Partitioned",
    )


def _clear_customer_session_cookie(response: Response) -> None:
    response.headers.append(
        "set-cookie",
        f"{CUSTOMER_SESSION_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned",
    )


def _verify_same_origin_ajax(request: Request) -> bool:
    xrw = (request.headers.get("x-requested-with") or "").strip().lower()
    if xrw != "xmlhttprequest":
        return False
    origin = (request.headers.get("origin") or "").strip()
    if origin:
        from urllib.parse import urlparse

        origin_host = (urlparse(origin).netloc or "").lower()
        req_host = (
            (request.headers.get("x-forwarded-host") or request.headers.get("host") or "")
            .split(",")[0]
            .strip()
            .lower()
        )
        if req_host and origin_host != req_host:
            return False
    return True


def _verify_origin_host_if_present(request: Request) -> bool:
    origin = (request.headers.get("origin") or "").strip()
    if not origin:
        return True
    from urllib.parse import urlparse

    origin_host = (urlparse(origin).netloc or "").lower()
    req_host = (
        (request.headers.get("x-forwarded-host") or request.headers.get("host") or "")
        .split(",")[0]
        .strip()
        .lower()
    )
    if req_host and origin_host != req_host:
        return False
    return True


def _sanitize_participant(participant: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": participant.get("id", ""),
        "phoneNumber": participant.get("phoneNumber", ""),
        "compactPhone": participant.get("compactPhone", ""),
        "maskedPhone": participant.get("maskedPhone", ""),
        "participantName": participant.get("participantName", ""),
        "email": participant.get("email", ""),
        "location": participant.get("location", ""),
        "country": participant.get("country", ""),
        "region": participant.get("region", ""),
        "hasPin": bool(participant.get("pinHash")),
        "verified": bool(participant.get("verified", True)),
        "registeredAt": participant.get("registeredAt", ""),
        "updatedAt": participant.get("updatedAt", ""),
    }


def _format_customer_message_time(raw: Any) -> str:
    value = _parse_iso_notification_time(raw)
    if not value:
        return str(raw or "")
    eat = value.astimezone(timezone(timedelta(hours=3)))
    return eat.strftime("%b %d, %Y · %I:%M %p").replace(" 0", " ")


def _customer_messages_for_phone(db: dict[str, Any], compact_phone: str) -> list[dict[str, Any]]:
    messages = [
        {
            **message,
            "kind": message.get("kind") or message.get("type") or "",
            "createdAtDisplay": message.get("createdAtDisplay")
            or _format_customer_message_time(message.get("createdAt")),
        }
        for message in db.get("customer_messages", [])
        if normalize_phone_key(message.get("recipientPhone")) == compact_phone
    ]
    for row in db.get("customer_notifications", []):
        if (
            normalize_phone_key(row.get("recipientPhone")) != compact_phone
            or row.get("inAppStatus") != "DELIVERED"
        ):
            continue
        messages.append({
            "id": row.get("id", ""),
            "notificationId": row.get("notificationId", ""),
            "kind": "ADMIN_BROADCAST",
            "type": "ADMIN_BROADCAST",
            "title": row.get("title", ""),
            "body": row.get("body", ""),
            "channel": row.get("channel", ""),
            "createdAt": row.get("deliveredAt") or row.get("createdAt", ""),
            "createdAtDisplay": _format_customer_message_time(
                row.get("deliveredAt") or row.get("createdAt")
            ),
            "read": bool(row.get("read")),
        })
    messages.sort(key=lambda message: str(message.get("createdAt") or ""), reverse=True)
    return messages


def _build_customer_tickets_payload(db: dict[str, Any], compact_phone: str) -> dict[str, Any]:
    participant = next(
        (
            p for p in db.get("participants", [])
            if normalize_phone_key(p.get("compactPhone") or p.get("phoneNumber")) == compact_phone
        ),
        {},
    )
    participant_id = str(participant.get("id") or "").strip()
    participant_email = str(participant.get("email") or "").strip().lower()

    def order_belongs_to_customer(order: dict[str, Any]) -> bool:
        if normalize_phone_key(order.get("phoneNumber")) == compact_phone:
            return True
        if participant_id and str(order.get("participantId") or order.get("userId") or "").strip() == participant_id:
            return True
        order_email = str(order.get("email") or order.get("customerEmail") or "").strip().lower()
        return bool(participant_email and order_email and order_email == participant_email)

    matched_orders = [
        o for o in db.get("orders", [])
        if isinstance(o, dict) and order_belongs_to_customer(o)
    ]
    pending_tickets: list[dict[str, Any]] = []
    sold_tickets: list[dict[str, Any]] = []
    rejected_orders: list[dict[str, Any]] = []

    for order in matched_orders:
        nums = list(order.get("ticketNumbers") or [])
        idx_nums = list(order.get("ticketIndexNumbers") or [])
        ticket_ids = list(order.get("ticketIds") or [])
        tx_ref = str(order.get("transactionRef") or order.get("telebirrRef") or "")
        channel = str(order.get("paymentChannel") or "Telebirr")

        if str(order.get("status") or "").upper() == "FAILED":
            rejected_orders.append(
                {
                    "orderId": order.get("id", ""),
                    "lotteryId": order.get("lotteryId", ""),
                    "carName": order.get("carName", ""),
                    "ticketNumbers": nums,
                    "totalPaidEtb": order.get("totalPaidEtb", 0),
                    "paymentChannel": channel,
                    "transactionRef": tx_ref,
                    "purchasedAt": order.get("purchasedAt", ""),
                    "rejectionReason": order.get("rejectionReason") or "Order rejected or expired.",
                }
            )
            continue

        for idx, raw in enumerate(nums):
            idx_raw = idx_nums[idx] if idx < len(idx_nums) else ""
            parsed_num = parse_ticket_number_001_to_2000(raw) or parse_ticket_number_001_to_2000(idx_raw)
            display_ticket = f"#{parsed_num}" if parsed_num else display_combination(raw)
            ticket_num = parsed_num or str(raw)
            ticket_id = (
                str(ticket_ids[idx])
                if idx < len(ticket_ids) and ticket_ids[idx]
                else f"TKT-{str(order.get('id', 'ORD')).replace('ORD-', '')}-{idx + 1}"
            )
            if is_pending_order(order):
                pending_tickets.append(
                    {
                        "orderId": order.get("id", ""),
                        "ticketId": ticket_id,
                        "lotteryId": order.get("lotteryId", ""),
                        "carName": order.get("carName", ""),
                        "drawDateDisplay": order.get("drawDateDisplay", ""),
                        "ticketNumber": ticket_num,
                        "displayTicket": display_ticket,
                        "status": order.get("status", "PENDING"),
                        "totalPaidEtb": order.get("totalPaidEtb", 0),
                        "serviceFeeEtb": order.get("serviceFeeEtb", 0),
                        "purchasedAt": order.get("purchasedAt", ""),
                        "purchasedAtMs": order.get("purchasedAtMs"),
                        "expiresAtIso": order.get("expiresAtIso", ""),
                        "paymentChannel": channel,
                        "transactionRef": tx_ref,
                        "telebirrRef": tx_ref,
                    }
                )
            elif is_paid_order(order):
                sold_tickets.append(
                    {
                        "orderId": order.get("id", ""),
                        "ticketId": ticket_id,
                        "lotteryId": order.get("lotteryId", ""),
                        "carName": order.get("carName", ""),
                        "drawDateDisplay": order.get("drawDateDisplay", ""),
                        "ticketNumber": ticket_num,
                        "displayTicket": display_ticket,
                        "participantName": order.get("participantName", ""),
                        "maskedPhone": order.get("maskedPhone") or mask_phone_number(str(order.get("phoneNumber") or "")),
                        "status": order.get("status", "PAID"),
                        "totalPaidEtb": order.get("totalPaidEtb", 0),
                        "serviceFeeEtb": order.get("serviceFeeEtb", 0),
                        "paidAt": order.get("paidAt") or order.get("purchasedAt", ""),
                        "approvedAt": order.get("approvedAt") or order.get("paidAt") or order.get("purchasedAt", ""),
                        "paymentChannel": channel,
                        "transactionRef": tx_ref,
                        "telebirrRef": tx_ref,
                    }
                )

    messages = _customer_messages_for_phone(db, compact_phone)
    unread_message_count = sum(1 for m in messages if not m.get("read"))

    return {
        "orders": matched_orders,
        "pendingTickets": pending_tickets,
        "soldTickets": sold_tickets,
        "rejectedOrders": rejected_orders,
        "messages": messages,
        "unreadMessageCount": unread_message_count,
    }


def _filter_operator_notifications(db: dict[str, Any], staff: dict[str, Any]) -> list[dict[str, Any]]:
    raw = db.get("operator_notifications", [])
    if staff.get("is_admin"):
        return list(raw)
    email = str(staff.get("email") or "").strip().lower()
    out: list[dict[str, Any]] = []
    for item in raw:
        if item.get("type") == "CUSTOMER_REGISTERED":
            out.append(item)
            continue
        op_email = str(item.get("operatorEmail") or "").strip().lower()
        if not op_email or op_email == email:
            out.append(item)
    return out


def _build_notification_members(db: dict[str, Any]) -> list[dict[str, Any]]:
    rounds_by_phone: dict[str, set[str]] = {}
    lotteries_by_id = {str(l.get("id") or ""): l for l in db.get("lotteries", [])}
    for order in db.get("orders", []):
        if not is_paid_order(order):
            continue
        phone_key = normalize_phone_key(order.get("phoneNumber"))
        lottery = lotteries_by_id.get(str(order.get("lotteryId") or ""))
        round_name = str((lottery or {}).get("name") or order.get("carName") or "").strip()
        if phone_key and round_name:
            rounds_by_phone.setdefault(phone_key, set()).add(round_name)

    members: list[dict[str, Any]] = []
    for participant in db.get("participants", []):
        if participant.get("disabledAt") or participant.get("disabled"):
            continue
        phone = str(participant.get("phoneNumber") or "")
        phone_key = normalize_phone_key(participant.get("compactPhone") or phone)
        name = str(participant.get("participantName") or "").strip() or "Registered member"
        round_names = sorted(rounds_by_phone.get(phone_key, set()))
        search_terms = [name, phone, *round_names]
        if any("land cruiser" in value.lower() for value in round_names):
            search_terms.append("land cruser")
        members.append({
            "id": str(participant.get("id") or ""),
            "name": name,
            "phoneNumber": phone,
            "maskedPhone": str(participant.get("maskedPhone") or mask_phone_number(phone)),
            "roundNames": round_names,
            "searchText": " ".join(search_terms).lower(),
        })
    return sorted(members, key=lambda member: (member["name"].lower(), member["phoneNumber"]))


def _notification_metrics(db: dict[str, Any], notification_id: str) -> dict[str, int | float]:
    campaign = next(
        (n for n in db.get("admin_notifications", []) if n.get("id") == notification_id),
        {},
    )
    channel = campaign.get("channel")
    recipients = [
        row for row in db.get("customer_notifications", [])
        if row.get("notificationId") == notification_id
    ]
    total = len(recipients)
    in_app_delivered = sum(1 for row in recipients if row.get("inAppStatus") == "DELIVERED")
    sms_sent = sum(1 for row in recipients if row.get("smsStatus") == "SENT")
    sms_failed = sum(1 for row in recipients if row.get("smsStatus") == "FAILED")
    delivered = sum(
        1
        for row in recipients
        if (
            (channel in ("In-App", "Both") and row.get("inAppStatus") == "DELIVERED")
            or (channel in ("SMS (+251)", "Both") and row.get("smsStatus") == "SENT")
        )
    )
    failed = (
        max(0, total - delivered)
        if campaign.get("status") in ("SENT", "FAILED")
        else 0
    )
    read = sum(
        1 for row in recipients
        if row.get("inAppStatus") == "DELIVERED" and bool(row.get("read"))
    )
    return {
        "totalTargeted": total,
        "delivered": delivered,
        "failed": failed,
        "read": read,
        "readPercent": round((read / in_app_delivered) * 100, 1) if in_app_delivered else 0.0,
        "inAppDelivered": in_app_delivered,
        "smsSent": sms_sent,
        "smsFailed": sms_failed,
    }


def _notification_campaign_for_admin(db: dict[str, Any], campaign: dict[str, Any]) -> dict[str, Any]:
    return {**campaign, "metrics": _notification_metrics(db, str(campaign.get("id") or ""))}


def _parse_notification_schedule(raw: str | None) -> datetime:
    if not raw:
        raise HTTPException(status_code=422, detail="Choose a date and time for the scheduled notification.")
    try:
        scheduled = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Enter a valid scheduled date and time.") from exc
    if scheduled.tzinfo is None:
        scheduled = scheduled.replace(tzinfo=timezone(timedelta(hours=3)))
    scheduled = scheduled.astimezone(timezone.utc)
    if scheduled <= datetime.now(timezone.utc):
        raise HTTPException(status_code=422, detail="Scheduled time must be in the future.")
    return scheduled


def _send_admin_notification_sms(phone_number: str, message: str) -> dict[str, str]:
    phone = normalize_ethio_phone(phone_number)
    compact_phone = re.sub(r"\s+", "", phone)
    if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
        return {"status": "FAILED", "provider": "VALIDATION", "error": "Recipient phone number is invalid."}
    if not ETHIO_SMS_GATEWAY_URL or not ETHIO_SMS_API_KEY:
        return {
            "status": "FAILED",
            "provider": "NOT_CONFIGURED",
            "error": "SMS gateway is not configured.",
        }

    body_bytes = json.dumps({
        "to": compact_phone,
        "sender_id": ETHIO_SMS_SENDER_ID,
        "message": message,
    }).encode("utf-8")
    req = urllib.request.Request(
        ETHIO_SMS_GATEWAY_URL,
        data=body_bytes,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {ETHIO_SMS_API_KEY}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as response:
            if 200 <= response.status < 300:
                return {"status": "SENT", "provider": "ETHIO_SMS_GATEWAY", "error": ""}
            return {
                "status": "FAILED",
                "provider": "ETHIO_SMS_GATEWAY",
                "error": f"SMS gateway returned HTTP {response.status}.",
            }
    except urllib.error.HTTPError as exc:
        return {
            "status": "FAILED",
            "provider": "ETHIO_SMS_GATEWAY",
            "error": f"SMS gateway returned HTTP {exc.code}.",
        }
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        reason = getattr(exc, "reason", None)
        detail = str(reason or exc).strip()[:160]
        return {
            "status": "FAILED",
            "provider": "ETHIO_SMS_GATEWAY",
            "error": f"SMS gateway request failed: {detail or 'network error'}.",
        }


def _dispatch_admin_notification_campaign(notification_id: str) -> None:
    with NOTIFICATION_DISPATCH_LOCK:
        try:
            with ORDER_TX_LOCK:
                db = store.get_all()
                campaign = next(
                    (n for n in db.get("admin_notifications", []) if n.get("id") == notification_id),
                    None,
                )
                if not campaign or campaign.get("status") not in ("QUEUED", "SCHEDULED"):
                    return
                scheduled = _parse_iso_notification_time(campaign.get("scheduledAt"))
                if scheduled and scheduled > datetime.now(timezone.utc):
                    return
                campaign["status"] = "DISPATCHING"
                campaign["dispatchStartedAt"] = datetime.now(timezone.utc).isoformat()
                recipients = [
                    dict(row) for row in db.get("customer_notifications", [])
                    if row.get("notificationId") == notification_id
                ]
                channel = str(campaign.get("channel") or "")
                if channel in ("In-App", "Both"):
                    now = datetime.now(timezone.utc).isoformat()
                    for row in db.get("customer_notifications", []):
                        if row.get("notificationId") == notification_id:
                            row["inAppStatus"] = "DELIVERED"
                            row["deliveredAt"] = now
                store.save_all(db)

            if channel in ("SMS (+251)", "Both"):
                sms_message = f"{campaign.get('title', '').strip()}: {campaign.get('body', '').strip()}"

                def deliver(row: dict[str, Any]) -> tuple[str, dict[str, str]]:
                    result = _send_admin_notification_sms(
                        str(row.get("recipientPhone") or ""),
                        sms_message,
                    )
                    return str(row.get("id") or ""), result

                with ThreadPoolExecutor(max_workers=8) as executor:
                    for recipient_id, result in executor.map(deliver, recipients):
                        with ORDER_TX_LOCK:
                            db = store.get_all()
                            recipient = next(
                                (row for row in db.get("customer_notifications", []) if row.get("id") == recipient_id),
                                None,
                            )
                            if recipient:
                                recipient["smsStatus"] = result["status"]
                                recipient["smsProvider"] = result["provider"]
                                if result["error"]:
                                    recipient["smsError"] = result["error"]
                                recipient["smsAttemptedAt"] = datetime.now(timezone.utc).isoformat()
                                store.save_all(db)

            with ORDER_TX_LOCK:
                db = store.get_all()
                campaign = next(
                    (n for n in db.get("admin_notifications", []) if n.get("id") == notification_id),
                    None,
                )
                if not campaign:
                    return
                metrics = _notification_metrics(db, notification_id)
                campaign["status"] = "SENT" if metrics["delivered"] else "FAILED"
                metrics = _notification_metrics(db, notification_id)
                campaign["completedAt"] = datetime.now(timezone.utc).isoformat()
                if metrics["delivered"] == 0:
                    errors = [
                        str(row.get("smsError"))
                        for row in db.get("customer_notifications", [])
                        if row.get("notificationId") == notification_id and row.get("smsError")
                    ]
                    campaign["failureReason"] = (errors[0] if errors else "No delivery channel accepted the notification.")[:500]
                append_operator_audit_log(
                    db,
                    action="ADMIN_NOTIFICATION_DISPATCHED",
                    actor_email=str(campaign.get("createdBy") or ""),
                    actor_role="admin",
                    summary=f"Notification {notification_id} completed: {metrics['delivered']} delivered, {metrics['failed']} failed.",
                )
                store.save_all(db)
        except Exception as exc:
            logging.exception("Notification campaign dispatch failed for %s", notification_id)
            with ORDER_TX_LOCK:
                db = store.get_all()
                campaign = next(
                    (n for n in db.get("admin_notifications", []) if n.get("id") == notification_id),
                    None,
                )
                if campaign and campaign.get("status") == "DISPATCHING":
                    campaign["status"] = "FAILED"
                    campaign["completedAt"] = datetime.now(timezone.utc).isoformat()
                    campaign["failureReason"] = f"Dispatch error: {str(exc)[:400]}"
                    store.save_all(db)


def _parse_iso_notification_time(raw: Any) -> datetime | None:
    try:
        value = datetime.fromisoformat(str(raw or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _dispatch_due_admin_notifications() -> None:
    now = datetime.now(timezone.utc)
    db = store.get_all()
    due_ids = [
        str(campaign.get("id") or "")
        for campaign in db.get("admin_notifications", [])
        if campaign.get("status") in ("QUEUED", "SCHEDULED")
        and (scheduled := _parse_iso_notification_time(campaign.get("scheduledAt"))) is not None
        and scheduled <= now
    ]
    for notification_id in due_ids:
        _dispatch_admin_notification_campaign(notification_id)


def _recover_interrupted_admin_notifications() -> None:
    with ORDER_TX_LOCK:
        db = store.get_all()
        changed = False
        for campaign in db.get("admin_notifications", []):
            if campaign.get("status") == "DISPATCHING":
                campaign["status"] = "FAILED"
                campaign["completedAt"] = datetime.now(timezone.utc).isoformat()
                campaign["failureReason"] = "Dispatch was interrupted by a server restart. Review delivery metrics before sending again."
                changed = True
        if changed:
            store.save_all(db)


async def _admin_notification_scheduler_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(_dispatch_due_admin_notifications)
        except Exception:
            logging.exception("Scheduled notification polling failed.")
        await asyncio.sleep(10)


def _resolve_customer_session_payload(request: Request, db: dict[str, Any]) -> dict[str, Any]:
    sess = _verify_customer_session_cookie(request, db)
    if not sess:
        return {
            "authenticated": False,
            "customer": None,
            "orders": [],
            "pendingTickets": [],
            "soldTickets": [],
            "rejectedOrders": [],
            "messages": [],
            "unreadMessageCount": 0,
        }
    participant = next(
        (
            p
            for p in db.get("participants", [])
            if p.get("compactPhone") == sess["phone"] or p.get("id") == sess["sub"]
        ),
        None,
    )
    if not participant or participant.get("disabledAt") or participant.get("disabled"):
        return {
            "authenticated": False,
            "customer": None,
            "orders": [],
            "pendingTickets": [],
            "soldTickets": [],
            "rejectedOrders": [],
            "messages": [],
            "unreadMessageCount": 0,
        }
    return {
        "authenticated": True,
        "customer": _sanitize_participant(participant),
        **_build_customer_tickets_payload(db, participant["compactPhone"]),
    }


def _build_live_draw_showcase(db: dict[str, Any]) -> dict[str, Any]:
    latest = db.get("latest_draw")
    if isinstance(latest, dict) and latest.get("drawType") in ("ONE_SPIN", "DIGIT_BY_DIGIT"):
        lottery_id = str(latest.get("lotteryId") or "")
        sold_by_id = {
            str(entry.get("ticketId") or ""): str(entry.get("ticketNumber") or "")
            for entry in get_lottery_registered_tickets(db, lottery_id)
        }

        def ticket_sequence(raw_number: Any) -> tuple[str, list[int]] | None:
            parsed_number = parse_ticket_number_001_to_2000(raw_number)
            if parsed_number is None:
                return None
            number = int(parsed_number)
            return format_ticket_number3(number), [
                number // 1000,
                number // 100 % 10,
                number // 10 % 10,
                number % 10,
            ]

        if latest.get("drawType") == "ONE_SPIN":
            winner = ticket_sequence(latest.get("winningCombination"))
            ticket_id = str(latest.get("winningTicketId") or "")
            if not winner or not ticket_id or sold_by_id.get(ticket_id) != winner[0]:
                return {
                    "officialDrawAvailable": False,
                    "status": "WAITING_FOR_OPERATOR",
                    "latestDraw": None,
                }
            latest = {
                **latest,
                "round1Sequence": winner[1],
                "round2Sequence": winner[1],
                "round3Sequence": winner[1],
                "winningCombination": winner[0],
            }
        else:
            prize_winners = latest.get("prizeWinners")
            attempts = latest.get("drawAttempts")
            winning_ticket_ids: set[str] = set()
            valid = isinstance(prize_winners, list) and len(prize_winners) == 3
            if valid:
                for prize_winner in prize_winners:
                    if not isinstance(prize_winner, dict):
                        valid = False
                        break
                    winner = ticket_sequence(prize_winner.get("ticketNumber"))
                    ticket_id = str(prize_winner.get("winningTicketId") or "")
                    if (
                        not winner
                        or not ticket_id
                        or sold_by_id.get(ticket_id) != winner[0]
                        or ticket_id in winning_ticket_ids
                    ):
                        valid = False
                        break
                    winning_ticket_ids.add(ticket_id)

            if valid and isinstance(attempts, list) and attempts:
                for attempt in attempts:
                    if not isinstance(attempt, dict):
                        valid = False
                        break
                    rolled = ticket_sequence(attempt.get("ticketNumber"))
                    sequence = attempt.get("sequence")
                    if not rolled or sequence != rolled[1]:
                        valid = False
                        break
                    if attempt.get("outcomeStatus") == "REGISTERED_MATCH":
                        ticket_id = str(attempt.get("winningTicketId") or "")
                        if sold_by_id.get(ticket_id) != rolled[0] or ticket_id not in winning_ticket_ids:
                            valid = False
                            break
            else:
                valid = False

            primary = prize_winners[0] if valid else {}
            primary_ticket = ticket_sequence(primary.get("ticketNumber")) if valid else None
            if (
                not valid
                or not primary_ticket
                or latest.get("round3Sequence") != primary_ticket[1]
                or latest.get("winningTicketId") != primary.get("winningTicketId")
            ):
                return {
                    "officialDrawAvailable": False,
                    "status": "WAITING_FOR_OPERATOR",
                    "latestDraw": None,
                }

    if isinstance(latest, dict) and latest.get("drawType") in ("ONE_SPIN", "DIGIT_BY_DIGIT"):
        return {
            "officialDrawAvailable": True,
            "status": "OFFICIAL_COMPLETE",
            **latest,
            "digitRange": [MIN_PICK_DIGIT, MAX_PICK_DIGIT],
            "participantName": latest.get("participantName") or "Verified Participant",
        }

    return {
        "officialDrawAvailable": False,
        "status": "WAITING_FOR_OPERATOR",
        "latestDraw": None,
    }


def _is_customer_visible_lottery(lottery: dict[str, Any]) -> bool:
    operator_email = str(lottery.get("operatorEmail") or "").strip()
    return bool(operator_email)


# ---------------------------------------------------------------------------
# Public & Portal HTML Routes
# ---------------------------------------------------------------------------

@app.get("/logo-am.png")
@app.get("/car logo.png")
def logo_am_image():
    image_path = BASE_DIR / "car logo.png"
    if not image_path.is_file():
        raise HTTPException(status_code=404, detail="car logo.png was not found")
    return FileResponse(image_path, media_type="image/png")


@app.get("/hero-car.png")
@app.get("/front.webp")
def hero_car_image():
    image_path = BASE_DIR / "front.webp"
    if not image_path.is_file():
        raise HTTPException(status_code=404, detail="front.webp was not found")
    return FileResponse(image_path, media_type="image/webp")


def _landing_template_response(
    request: Request,
    lang: Language,
    template_name: str,
    context: dict[str, Any] | None = None,
) -> HTMLResponse:
    template_context = {
        "request": request,
        **_template_globals(lang),
        **(context or {}),
    }
    response = templates.TemplateResponse(template_name, template_context)
    response.set_cookie(
        LANG_COOKIE_NAME,
        lang,
        max_age=60 * 60 * 24 * 365,
        samesite="lax",
    )
    return response


@app.get("/", response_class=HTMLResponse)
def home_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    return customer_home(request, ethio_car_lottery_lang)


@app.get("/lotteries", response_class=HTMLResponse)
def lotteries_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    return RedirectResponse(url=f"/?lang={lang}", status_code=302)


@app.get("/how-it-works", response_class=HTMLResponse)
def how_it_works_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    return _landing_template_response(request, lang, "how_it_works.html")


@app.get("/winners", response_class=HTMLResponse)
def winners_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    db = store.get_all()
    return _landing_template_response(
        request,
        lang,
        "winners.html",
        {"winners": _build_official_published_winners(db)},
    )


@app.get("/rules", response_class=HTMLResponse)
def rules_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    return _landing_template_response(request, lang, "rules.html")


@app.get("/contact")
def contact_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    return RedirectResponse(
        url=f"/?section=contact&lang={lang}",
        status_code=302,
    )


def customer_home(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)

    raw_section = (request.query_params.get("section") or "").strip().lower()
    section = SECTION_ALIASES.get(raw_section, raw_section)
    active_section = (
        section
        if section in VALID_SECTIONS and section != "lotteries"
        else None
    )
    unauthorized = request.query_params.get("unauthorized") == "1"

    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    active_lotteries = [
        {**l, "serviceFeeEtb": get_lottery_service_fee_etb(l)}
        for l in db["lotteries"]
        if (l.get("status") or "active") == "active"
        and _is_customer_visible_lottery(l)
    ]
    registered_members_count = len(db.get("participants", []))
    starting_ticket_price = min(
        (int(lottery.get("ticketPriceEtb") or 2000) for lottery in active_lotteries),
        default=2000,
    )

    customer_session_payload = _resolve_customer_session_payload(request, db)
    customer = customer_session_payload.get("customer")
    customer_phone = str(customer.get("compactPhone") or "") if customer else ""
    customer_orders = customer_session_payload.get("orders", []) if customer else []
    customer_sms_receipts = [
        receipt
        for receipt in db.get("sms_receipts", [])
        if customer_phone
        and normalize_phone_key(receipt.get("phoneNumber")) == customer_phone
    ]

    context = {
        "request": request,
        **_template_globals(lang),
        "active_section": active_section,
        "unauthorized": unauthorized,
        "lotteries": active_lotteries,
        "registered_members_count": registered_members_count,
        "cars_awarded_count": 2,
        "total_prize_value_etb": 1_000_000,
        "starting_ticket_price": starting_ticket_price,
        "taken_combinations_map": _build_taken_combinations_map(db),
        "pending_combinations_map": _build_pending_combinations_map(db),
        "taken_ticket_numbers_map": _build_taken_ticket_numbers_map(db),
        "pending_ticket_numbers_map": _build_pending_ticket_numbers_map(db),
        "live_draw_showcase": _build_live_draw_showcase(db),
        "winners": _build_official_published_winners(db),
        "audit_logs": db["audit_logs"],
        "prizes": _sanitize_prizes(db.get("prizes", [])),
        "draw_results": db.get("draw_results", []),
        "verified_participants": build_verified_participants(
            {**db, "orders": customer_orders}
        ),
        "orders": customer_orders,
        "sms_receipts": customer_sms_receipts,
        "customer_session": customer_session_payload,
        "members_by_lottery": (
            build_members_by_lottery(db)
            if customer_session_payload.get("authenticated")
            else []
        ),
        "admin_preview": False,
    }
    response = templates.TemplateResponse("customer.html", context)
    if customer_session_payload.get("authenticated"):
        response.headers["Cache-Control"] = "private, no-store"
    response.set_cookie(LANG_COOKIE_NAME, lang, max_age=60 * 60 * 24 * 365, samesite="lax")
    return response


@app.get("/telebirr/checkout/{order_id}", response_class=HTMLResponse)
def telebirr_checkout_page(
    order_id: str,
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    db = store.get_all()
    order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
    if not order:
        return RedirectResponse(url=f"/lotteries?section=dashboard&lang={lang}", status_code=302)
    sms_receipt = next(
        (s for s in db.get("sms_receipts", []) if s.get("orderId") == order_id),
        None,
    )
    response = templates.TemplateResponse(
        "telebirr_checkout.html",
        {
            "request": request,
            **_template_globals(lang),
            "order": order,
            "is_paid": is_paid_order(order),
            "sms_receipt": sms_receipt,
            "sandbox_mode": _is_telebirr_sandbox_effective(),
        },
    )
    response.set_cookie(LANG_COOKIE_NAME, lang, max_age=60 * 60 * 24 * 365, samesite="lax")
    return response


@app.get("/portal/login", response_class=HTMLResponse)
def portal_login_page(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    portal = (request.query_params.get("portal") or "company").strip().lower()
    if portal not in ("admin", "company"):
        portal = "company"
    error_msg = request.query_params.get("error", "")
    pending_msg = ""
    if request.query_params.get("pending"):
        pending_msg = "Your operator registration is pending Super Admin approval. You will receive an email with your login credentials once approved."
    success_msg = ""
    if request.query_params.get("success") == "registered":
        success_msg = "Application submitted! Your operator registration is pending Super Admin approval. You will receive an email with your login credentials once approved."

    response = templates.TemplateResponse(
        "portal_login.html",
        {
            "request": request,
            **_template_globals(lang),
            "portal": portal,
            "error_msg": error_msg,
            "pending_msg": pending_msg,
            "success_msg": success_msg,
        },
    )
    response.set_cookie(LANG_COOKIE_NAME, lang, max_age=60 * 60 * 24 * 365, samesite="lax")
    return response


@app.post("/portal/register-operator")
def portal_register_operator(
    request: Request,
    company_name: str = Form(...),
    full_name: str = Form(...),
    email: str = Form(...),
    phone_number: str = Form(...),
    permit_number: str = Form(""),
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    db = store.get_all()
    clean_email = email.strip().lower()
    clean_phone = normalize_ethio_phone(phone_number) or phone_number.strip()
    phone_key = normalize_phone_key(clean_phone)
    apps = db.get("operator_applications", [])

    existing = next(
        (a for a in apps if a.get("email", "").strip().lower() == clean_email or a.get("compactPhone") == phone_key),
        None,
    )
    if existing:
        if existing.get("status") == "pending":
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&pending=1",
                status_code=303,
            )
        if existing.get("status") == "approved":
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&error=An+approved+operator+already+exists+with+this+email+or+phone.+Please+sign+in.",
                status_code=303,
            )

    new_app = {
        "id": f"OP-APP-{int(time.time())}-{secrets.token_hex(3)}",
        "companyName": company_name.strip(),
        "fullName": full_name.strip(),
        "email": clean_email,
        "phoneNumber": clean_phone,
        "compactPhone": phone_key,
        "permitNumber": permit_number.strip(),
        "status": "pending",
        "mustChangePassword": True,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    apps.insert(0, new_app)
    db["operator_applications"] = apps
    store.save_all(db)

    return RedirectResponse(
        url=f"/portal/login?portal=company&lang={lang}&success=registered",
        status_code=303,
    )


@app.post("/portal/login")
def portal_login_submit(
    request: Request,
    portal: str = Form("company"),
    email: str | None = Form(None),
    passcode: str | None = Form(None),
    login_id: str | None = Form(None),
    password: str | None = Form(None),
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    target_portal = "admin" if portal == "admin" else "company"
    db = store.get_all()

    # Operator password sign-in branch
    if target_portal == "company" and (login_id or password):
        user_id = (login_id or "").strip()
        pwd = password or ""
        if not user_id or not pwd:
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&error=Please+enter+your+Login+ID+and+password.",
                status_code=303,
            )

        apps = db.get("operator_applications", [])
        lower_id = user_id.lower()
        phone_key = normalize_phone_key(user_id)
        op = next(
            (
                a
                for a in apps
                if (lower_id and a.get("email", "").strip().lower() == lower_id)
                or (phone_key and a.get("compactPhone") == phone_key)
            ),
            None,
        )

        if not op:
            is_admin, is_company = _get_user_roles(lower_id, db)
            if (
                (is_admin or is_company)
                and PORTAL_PASSCODE
                and hmac.compare_digest(pwd.strip(), PORTAL_PASSCODE)
            ):
                token = _sign_session(
                    {
                        "email": lower_id,
                        "exp": int(time.time()) + 60 * 60 * 12,
                    }
                )
                response = RedirectResponse(url=f"/company?lang={lang}", status_code=303)
                response.set_cookie(
                    SESSION_COOKIE_NAME,
                    token,
                    httponly=True,
                    samesite="lax",
                    max_age=60 * 60 * 12,
                )
                return response

            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&error=Invalid+Login+ID+or+password.+If+you+have+not+applied+yet,+switch+to+Register+Operator+/+Company.",
                status_code=303,
            )

        if op.get("status") == "pending":
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&pending=1",
                status_code=303,
            )

        if op.get("status") == "suspended":
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&error=This+operator+account+has+been+suspended+by+the+Super+Admin.",
                status_code=303,
            )

        if op.get("status") == "rejected":
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&error=This+operator+application+was+rejected+by+the+Super+Admin.",
                status_code=303,
            )

        if op.get("status") != "approved" or not _verify_operator_password(pwd, op.get("passwordHash", "")):
            return RedirectResponse(
                url=f"/portal/login?portal=company&lang={lang}&error=Invalid+Login+ID+or+password.",
                status_code=303,
            )

        token = _sign_session(
            {
                "email": op.get("email", "").strip().lower(),
                "exp": int(time.time()) + 60 * 60 * 12,
            }
        )
        response = RedirectResponse(url=f"/company?lang={lang}", status_code=303)
        response.set_cookie(
            SESSION_COOKIE_NAME,
            token,
            httponly=True,
            samesite="lax",
            max_age=60 * 60 * 12,
        )
        return response

    # Standard Admin / Passcode sign-in branch
    clean_email = (email or "").strip().lower()
    clean_passcode = passcode or ""
    is_admin, is_company = _get_user_roles(clean_email, db)

    if not PORTAL_PASSCODE:
        return RedirectResponse(
            url=f"/portal/login?portal={target_portal}&lang={lang}&error=Portal+passcode+not+configured+in+environment.",
            status_code=303,
        )

    if not hmac.compare_digest(clean_passcode.strip(), PORTAL_PASSCODE):
        return RedirectResponse(
            url=f"/portal/login?portal={target_portal}&lang={lang}&error=Invalid+portal+passcode.",
            status_code=303,
        )

    if target_portal == "admin" and not is_admin:
        return RedirectResponse(url=f"/?lang={lang}&unauthorized=1", status_code=303)
    if target_portal == "company" and not (is_company or is_admin):
        return RedirectResponse(url=f"/?lang={lang}&unauthorized=1", status_code=303)

    token = _sign_session(
        {
            "email": clean_email,
            "exp": int(time.time()) + 60 * 60 * 12,
        }
    )
    dest = f"/{target_portal}?lang={lang}"
    response = RedirectResponse(url=dest, status_code=303)
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        httponly=True,
        samesite="lax",
        max_age=60 * 60 * 12,
    )
    return response


@app.post("/portal/logout")
def portal_logout(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    response = RedirectResponse(url=f"/?lang={lang}", status_code=303)
    response.delete_cookie(SESSION_COOKIE_NAME)
    return response


@app.get("/company", response_class=HTMLResponse)
def company_portal(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    staff = _current_staff_user(request, db)
    if not staff:
        return RedirectResponse(url=f"/portal/login?portal=company&lang={lang}", status_code=302)
    if not (staff["is_company"] or staff["is_admin"]):
        return RedirectResponse(url=f"/?lang={lang}&unauthorized=1", status_code=302)

    assigned_lotteries = [
        {
            **l,
            "serviceFeeEtb": get_lottery_service_fee_etb(l),
            "requireFullSoldBeforeDraw": bool(l.get("requireFullSoldBeforeDraw", False)),
            "localDrawInput": _to_local_datetime_input(l.get("drawDateIso", "")),
        }
        for l in db["lotteries"]
        if l.get("operatorEmail", "").strip().lower() == staff["email"]
    ]
    assigned_orders = [
        o
        for o in db["orders"]
        if o.get("operatorEmail", "").strip().lower() == staff["email"]
    ]

    assigned_lottery_ids = {l["id"] for l in assigned_lotteries}
    assigned_prizes = _sanitize_prizes(
        [p for p in db.get("prizes", []) if p.get("lotteryId") in assigned_lottery_ids]
    )
    assigned_draw_results = [
        r for r in db.get("draw_results", []) if r.get("lotteryId") in assigned_lottery_ids
    ]
    assigned_ops_logs = [
        log
        for log in db.get("operator_audit_logs", [])
        if log.get("actorEmail", "").strip().lower() == staff["email"]
        or log.get("lotteryId") in assigned_lottery_ids
    ][:200]

    filtered_notifs = _filter_operator_notifications(db, staff)
    unread_notifs_count = sum(1 for n in filtered_notifs if not n.get("read"))

    response = templates.TemplateResponse(
        "company.html",
        {
            "request": request,
            **_template_globals(lang),
            "staff": staff,
            "is_admin_preview": False,
            "lotteries": assigned_lotteries,
            "orders": assigned_orders,
            "prizes": assigned_prizes,
            "draw_results": assigned_draw_results,
            "financial_summaries": build_financial_summaries(db, staff["email"]),
            "audit_logs_ops": assigned_ops_logs,
            "notifications": filtered_notifs[:100],
            "unread_notifications_count": unread_notifs_count,
            "taken_ticket_numbers_map": _build_taken_ticket_numbers_map(db),
            "pending_ticket_numbers_map": _build_pending_ticket_numbers_map(db),
            "live_draw_showcase": _build_live_draw_showcase(db),
            "members_by_lottery": build_members_by_lottery(
                db,
                lottery_ids=assigned_lottery_ids,
                show_full_phone=True,
            ),
        },
    )
    response.headers["Cache-Control"] = "private, no-store"
    response.set_cookie(LANG_COOKIE_NAME, lang, max_age=60 * 60 * 24 * 365, samesite="lax")
    return response


@app.get("/admin", response_class=HTMLResponse)
def admin_portal(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    lang = _resolve_lang(request, ethio_car_lottery_lang)
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    staff = _current_staff_user(request, db)
    if not staff:
        return RedirectResponse(url=f"/portal/login?portal=admin&lang={lang}", status_code=302)
    if not staff["is_admin"]:
        return RedirectResponse(url=f"/?lang={lang}&unauthorized=1", status_code=302)

    view = (request.query_params.get("view") or "admin").strip().lower()
    if view not in ("admin", "company", "customer"):
        view = "admin"

    # Admin switching to Customer View inside /admin portal
    if view == "customer":
        active_lotteries = [
            {**l, "serviceFeeEtb": get_lottery_service_fee_etb(l)}
            for l in db["lotteries"]
            if (l.get("status") or "active") == "active"
            and _is_customer_visible_lottery(l)
        ]
        registered_members_count = len(db.get("participants", []))
        starting_ticket_price = min(
            (int(lottery.get("ticketPriceEtb") or 2000) for lottery in active_lotteries),
            default=2000,
        )
        response = templates.TemplateResponse(
            "customer.html",
            {
                "request": request,
                **_template_globals(lang),
                "active_section": None,
                "unauthorized": False,
                "lotteries": active_lotteries,
                "registered_members_count": registered_members_count,
                "cars_awarded_count": 2,
                "total_prize_value_etb": 1_000_000,
                "starting_ticket_price": starting_ticket_price,
                "taken_combinations_map": _build_taken_combinations_map(db),
                "pending_combinations_map": _build_pending_combinations_map(db),
                "taken_ticket_numbers_map": _build_taken_ticket_numbers_map(db),
                "pending_ticket_numbers_map": _build_pending_ticket_numbers_map(db),
                "live_draw_showcase": _build_live_draw_showcase(db),
                "winners": _build_official_published_winners(db),
                "audit_logs": db["audit_logs"],
                "prizes": _sanitize_prizes(db.get("prizes", [])),
                "draw_results": db.get("draw_results", []),
                "verified_participants": build_verified_participants(db),
                "orders": db["orders"],
                "sms_receipts": db.get("sms_receipts", []),
                "customer_session": _resolve_customer_session_payload(request, db),
                "admin_preview": True,
            },
        )
        response.set_cookie(LANG_COOKIE_NAME, lang, max_age=60 * 60 * 24 * 365, samesite="lax")
        return response

    lotteries_with_inputs = [
        {
            **l,
            "serviceFeeEtb": get_lottery_service_fee_etb(l),
            "requireFullSoldBeforeDraw": bool(l.get("requireFullSoldBeforeDraw", False)),
            "localDrawInput": _to_local_datetime_input(l.get("drawDateIso", "")),
        }
        for l in db["lotteries"]
    ]

    admin_notifs = _filter_operator_notifications(db, staff)
    unread_admin_notifs = sum(1 for n in admin_notifs if not n.get("read"))

    # Default Admin Console View
    total_tickets_sold = sum(l.get("ticketsSold", 0) for l in db["lotteries"])
    gross_revenue = sum(
        l.get("ticketsSold", 0) * l.get("ticketPriceEtb", 0) for l in db["lotteries"]
    )
    total_service_fees = sum(
        o.get("serviceFeeEtb", 0) for o in db["orders"] if is_payment_collected_order(o)
    )
    referrer_totals: dict[str, int] = {}
    for order in db.get("orders", []):
        code = str(order.get("agentCode") or "").strip()
        if code:
            referrer_totals[code] = referrer_totals.get(code, 0) + max(
                1, len(order.get("ticketNumbers") or [])
            )
    top_referrers = [
        {"code": code, "ticketCount": count}
        for code, count in sorted(
            referrer_totals.items(), key=lambda item: (-item[1], item[0])
        )[:10]
    ]

    participants_by_phone = {
        normalize_phone_key(participant.get("compactPhone") or participant.get("phoneNumber")): participant
        for participant in db.get("participants", [])
    }
    lotteries_by_id = {lottery.get("id"): lottery for lottery in db.get("lotteries", [])}
    winning_ticket_ids = {
        str(record.get("winningTicketId") or "")
        for record in [*db.get("winners", []), *db.get("prizes", [])]
        if record.get("winningTicketId")
    }
    admin_orders = []
    for order in db.get("orders", []):
        admin_order = dict(order)
        participant = participants_by_phone.get(normalize_phone_key(order.get("phoneNumber")))
        lottery = lotteries_by_id.get(order.get("lotteryId"))
        ticket_ids = {str(ticket_id) for ticket_id in order.get("ticketIds", []) if ticket_id}
        status = str(order.get("status") or "")
        is_drawn = bool(lottery and lottery.get("status") == "drawn")
        is_winner = status.lower() == "winner" or bool(ticket_ids & winning_ticket_ids)
        admin_order["hasCustomerAccount"] = participant is not None
        admin_order["customerAccountDisabled"] = bool(
            participant and (participant.get("disabledAt") or participant.get("disabled"))
        )
        admin_order["canCancel"] = (
            (is_pending_order(order) or is_paid_order(order))
            and not is_drawn
            and not is_winner
        )
        admin_orders.append(admin_order)

    account_participants = [
        {
            **participant,
            "displayPhone": normalize_ethio_phone(participant.get("phoneNumber") or ""),
        }
        for participant in db.get("participants", [])
    ]

    response = templates.TemplateResponse(
        "admin.html",
        {
            "request": request,
            **_template_globals(lang),
            "staff": staff,
            "portal_view": view,
            "lotteries": lotteries_with_inputs,
            "orders": admin_orders,
            "notification_members": _build_notification_members(db),
            "winners": _build_official_published_winners(db),
            "audit_logs": db["audit_logs"],
            "prizes": _sanitize_prizes(db.get("prizes", [])),
            "draw_results": db.get("draw_results", []),
            "financial_summaries": build_financial_summaries(db),
            "audit_logs_ops": db.get("operator_audit_logs", [])[:200],
            "notifications": admin_notifs[:100],
            "unread_notifications_count": unread_admin_notifs,
            "taken_ticket_numbers_map": _build_taken_ticket_numbers_map(db),
            "pending_ticket_numbers_map": _build_pending_ticket_numbers_map(db),
            "inquiries": db["inquiries"],
            "operators": db["operators"],
            "admins": db["admins"],
            "participants": account_participants,
            "total_tickets_sold": total_tickets_sold,
            "gross_revenue": gross_revenue,
            "total_service_fees": total_service_fees,
            "top_referrers": top_referrers,
            "live_draw_showcase": _build_live_draw_showcase(db),
        },
    )
    response.set_cookie(LANG_COOKIE_NAME, lang, max_age=60 * 60 * 24 * 365, samesite="lax")
    return response


# ---------------------------------------------------------------------------
# JSON API Endpoints
# ---------------------------------------------------------------------------

class PhoneRegisterPayload(BaseModel):
    phoneNumber: str = Field(..., min_length=8, max_length=32)
    participantName: str = Field(default="", max_length=120)
    country: str = Field(..., min_length=2, max_length=80)
    region: str = Field(default="Addis Ababa", max_length=80)


class DrawVerifyPayload(BaseModel):
    lotteryId: str
    combination: Any


class OrderCreatePayload(BaseModel):
    lotteryId: str
    participantName: str = Field(..., min_length=2, max_length=120)
    phoneNumber: str = Field(..., min_length=8, max_length=32)
    ticketNumbers: list[str] = Field(
        ...,
        min_length=1,
        max_length=MAX_PARTICIPANTS_PER_LOTTERY,
    )
    region: str = Field(default="Addis Ababa", max_length=80)
    registrationToken: str | None = Field(default=None, max_length=512)
    otpToken: str | None = Field(default=None, max_length=512)


class ContactCreatePayload(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=6, max_length=32)
    email: str = Field(..., min_length=5, max_length=160)
    message: str = Field(..., min_length=2, max_length=2000)


class AdminNotificationCreatePayload(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    body: str = Field(..., min_length=1, max_length=1000)
    channel: Literal["In-App", "SMS (+251)", "Both"]
    audienceType: Literal["ALL", "SELECTED"]
    participantIds: list[str] = Field(default_factory=list, max_length=5000)
    sendMode: Literal["NOW", "SCHEDULED"]
    scheduledAt: str | None = Field(default=None, max_length=64)


def _parse_market_value_input(raw: int | str) -> int:
    if isinstance(raw, int):
        return raw if raw > 0 else 0
    text = str(raw or "").strip()
    groups = re.findall(r"[\d,]+(?:\.\d+)?", text)
    best = 0
    for grp in groups:
        try:
            val = int(float(grp.replace(",", "")))
            if val > best:
                best = val
        except ValueError:
            continue
    return best


class LotteryCreatePayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    trim: str = Field(..., min_length=2, max_length=120)
    category: str = Field(..., min_length=2, max_length=60)
    carModelYear: str = Field("", max_length=120)
    startingTicketNumber: str = Field("", max_length=20)
    image: str = "/static/images/car_hyundai_tucson_2024_1795673880237.jpg"
    marketValueEtb: int | str
    marketValueDisplay: str = Field("", max_length=120)
    ticketPriceEtb: int = Field(..., gt=0)
    serviceFeeEtb: int = Field(default=SERVICE_FEE_PER_TICKET_ETB, ge=0)
    permitNumber: str = Field("", max_length=120)
    inspectionLocation: str = Field("", max_length=200)
    requireFullSoldBeforeDraw: bool = False
    clonedFromLotteryId: str = Field("", max_length=128)
    totalTickets: int = Field(..., ge=1, le=MAX_PARTICIPANTS_PER_LOTTERY)
    drawDateLocal: str
    specs: str = Field("", max_length=600)
    location: str = Field("", max_length=160)
    operatorEmail: str | None = None


class LotteryUpdatePayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    drawDateLocal: str
    operatorEmail: str = Field(..., min_length=5, max_length=160)
    ticketPriceEtb: int = Field(..., gt=0)
    serviceFeeEtb: int | None = Field(default=None, ge=0)
    permitNumber: str | None = Field(default=None, max_length=120)
    inspectionLocation: str | None = Field(default=None, max_length=200)
    requireFullSoldBeforeDraw: bool | None = None
    totalTickets: int = Field(..., ge=1, le=MAX_PARTICIPANTS_PER_LOTTERY)
    status: Literal["active", "paused", "drawn"]


class LotteryRulesPayload(BaseModel):
    requireFullSoldBeforeDraw: bool


class OfflineCashBookingPayload(BaseModel):
    lotteryId: str
    participantName: str = Field(..., min_length=2, max_length=120)
    phoneNumber: str = Field(..., min_length=8, max_length=32)
    region: str = Field(default="Addis Ababa", max_length=80)
    ticketNumbers: list[str] = Field(
        ...,
        min_length=1,
        max_length=MAX_PARTICIPANTS_PER_LOTTERY,
    )
    agentCode: str = Field(default="", max_length=64)
    cashReceiptRef: str = Field(default="", max_length=64)
    transactionRef: str = Field(default="", max_length=64)


class DrawExecutePayload(BaseModel):
    lotteryId: str
    lockId: str
    winnerMaskedName: str = "M***** A."
    winnerCity: str = "Addis Ababa"
    observer: str = "Addis Notary & Audit LLP"


class DrawPoolLockPayload(BaseModel):
    lotteryId: str


class DrawBackupPayload(BaseModel):
    lotteryId: str
    lockId: str


class DrawWinnerSmsPayload(DrawBackupPayload):
    ticketId: str


class InquiryStatusPayload(BaseModel):
    status: Literal["new", "reviewed", "resolved"]


class PrizeClaimStatusPayload(BaseModel):
    claimStatus: Literal["Assigned", "Verification Pending", "Handed Over"]


class StaffGrantPayload(BaseModel):
    uid: str = Field(..., pattern=r"^[a-zA-Z0-9_-]{2,128}$")
    email: str = Field(..., min_length=5, max_length=160)
    label: str = Field(..., min_length=2, max_length=80)


class CustomerRegisterPayload(BaseModel):
    fullName: str | None = None
    participantName: str | None = None
    phoneNumber: str
    pin: str
    country: str = Field(..., min_length=2, max_length=80)
    location: str | None = Field(default=None, max_length=160)


class CustomerLoginPayload(BaseModel):
    phoneNumber: str
    pin: str


class AdminCustomerPinResetPayload(BaseModel):
    phoneNumber: str = Field(..., min_length=8, max_length=32)
    newPin: str = Field(..., min_length=4, max_length=4)
    identityVerified: bool = False


class AdminCustomerDisablePayload(BaseModel):
    phoneNumber: str = Field(..., min_length=8, max_length=32)


@app.get("/api/customer/me")
def get_customer_me(request: Request):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    payload = _resolve_customer_session_payload(request, db)
    resp = JSONResponse(content=payload)
    resp.headers["Cache-Control"] = "private, no-store"
    if request.cookies.get(CUSTOMER_SESSION_COOKIE) and not payload["authenticated"]:
        _clear_customer_session_cookie(resp)
    return resp


@app.get("/api/members-by-lottery")
def get_members_by_lottery(request: Request, response: Response):
    db = store.get_all()
    response.headers["Cache-Control"] = "private, no-store"
    staff = _current_staff_user(request, db)
    if staff:
        assigned_ids = {
            str(lottery.get("id") or "")
            for lottery in db.get("lotteries", [])
            if staff["is_admin"]
            or str(lottery.get("operatorEmail") or "").strip().lower() == staff["email"]
        }
        return {
            "rounds": build_members_by_lottery(
                db,
                lottery_ids=assigned_ids,
                show_full_phone=True,
            )
        }

    customer_session = _resolve_customer_session_payload(request, db)
    if not customer_session.get("authenticated"):
        raise HTTPException(status_code=401, detail="Please sign in to view member ticket history.")
    return {"rounds": build_members_by_lottery(db)}


@app.get("/api/state")
def get_platform_state(request: Request, response: Response):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    response.headers["Cache-Control"] = "private, no-store"
    customer_session = _resolve_customer_session_payload(request, db)
    customer = customer_session.get("customer")
    customer_phone = str(customer.get("compactPhone") or "") if customer else ""
    sms_receipts = [
        receipt
        for receipt in db.get("sms_receipts", [])
        if customer_phone
        and normalize_phone_key(receipt.get("phoneNumber")) == customer_phone
    ]
    return {
        "lotteries": [
            {
                **l,
                "serviceFeeEtb": get_lottery_service_fee_etb(l),
                "requireFullSoldBeforeDraw": bool(l.get("requireFullSoldBeforeDraw", False)),
            }
            for l in db.get("lotteries", [])
        ],
        "orders": customer_session.get("orders", []),
        "smsReceipts": sms_receipts,
        "winners": _build_official_published_winners(db),
        "auditLogs": db.get("audit_logs", []),
        "prizes": _sanitize_prizes(db.get("prizes", [])),
        "drawResults": db.get("draw_results", []),
        "verifiedParticipants": build_verified_participants(
            {**db, "orders": customer_session.get("orders", [])}
        ),
        "latestDraw": db.get("latest_draw"),
        "takenCombinations": _build_taken_combinations_map(db),
        "pendingCombinations": _build_pending_combinations_map(db),
        "takenTicketNumbers": _build_taken_ticket_numbers_map(db),
        "pendingTicketNumbers": _build_pending_ticket_numbers_map(db),
    }


@app.post("/api/customer/register")
def register_customer_account(request: Request, payload: CustomerRegisterPayload):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")

    full_name = (payload.fullName or payload.participantName or "").strip()[:120]
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Enter your full name (at least 2 characters).")
    location = (payload.location or "").strip()[:160]
    country = payload.country.strip()
    if not 2 <= len(country) <= 80:
        raise HTTPException(status_code=400, detail="Enter a valid Country / Region.")

    clean_phone = normalize_ethio_phone(payload.phoneNumber)
    compact_phone = re.sub(r"\s+", "", clean_phone)
    if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
        raise HTTPException(
            status_code=400,
            detail="Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).",
        )

    raw_pin = payload.pin.strip()
    if not re.fullmatch(r"\d{4}", raw_pin):
        raise HTTPException(status_code=400, detail="PIN must be exactly 4 digits.")

    with ORDER_TX_LOCK:
        db = store.get_all()
        participants = db.setdefault("participants", [])
        existing = next((p for p in participants if p.get("compactPhone") == compact_phone), None)
        if existing:
            return JSONResponse(
                status_code=409,
                content={
                    "code": "ALREADY_REGISTERED",
                    "detail": "This phone number is already registered. Please switch to Login.",
                },
            )

        now_iso = datetime.now().isoformat(timespec="seconds")
        participant: dict[str, Any] = {
            "id": f"USR-{secrets.token_hex(4).upper()}",
            "phoneNumber": clean_phone,
            "compactPhone": compact_phone,
            "maskedPhone": mask_phone_number(clean_phone),
            "participantName": full_name,
            "location": location,
            "country": country,
            "pinHash": _hash_pin(raw_pin),
            "verified": True,
            "registeredAt": now_iso,
            "updatedAt": now_iso,
        }
        participants.insert(0, participant)
        append_operator_notification(
            db,
            notif_type="CUSTOMER_REGISTERED",
            title="New Customer Registered",
            message=f"{full_name} ({mask_phone_number(clean_phone)}) created a buyer account.",
            participant_name=full_name,
            phone_number=clean_phone,
            masked_phone=mask_phone_number(clean_phone),
            operator_email="",
        )
        store.save_all(db)

        token = _sign_customer_session(
            participant["id"],
            participant["compactPhone"],
            int(participant.get("sessionVersion", 0)),
        )
        body = {
            "ok": True,
            "authenticated": True,
            "customer": _sanitize_participant(participant),
            **_build_customer_tickets_payload(db, participant["compactPhone"]),
        }
        resp = JSONResponse(status_code=201, content=body)
        _set_customer_session_cookie(resp, token)
        return resp


@app.post("/api/customer/login")
def login_customer_account(request: Request, payload: CustomerLoginPayload):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")

    clean_phone = normalize_ethio_phone(payload.phoneNumber)
    compact_phone = re.sub(r"\s+", "", clean_phone)
    if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
        raise HTTPException(
            status_code=400,
            detail="Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).",
        )

    raw_pin = payload.pin.strip()
    if not re.fullmatch(r"\d{4}", raw_pin):
        raise HTTPException(status_code=400, detail="PIN must be exactly 4 digits.")

    with ORDER_TX_LOCK:
        db = store.get_all()
        existing = next(
            (p for p in db.get("participants", []) if p.get("compactPhone") == compact_phone),
            None,
        )
        if not existing:
            return JSONResponse(
                status_code=404,
                content={
                    "code": "NOT_REGISTERED",
                    "detail": "No account found for this phone number. Please switch to Register.",
                },
            )

        if existing.get("disabledAt") or existing.get("disabled"):
            return JSONResponse(
                status_code=403,
                content={
                    "code": "ACCOUNT_DISABLED",
                    "detail": "This customer account is disabled. Contact an administrator for assistance.",
                },
            )

        if not existing.get("pinHash"):
            return JSONResponse(
                status_code=401,
                content={
                    "code": "PIN_NOT_SET",
                    "requiresPin": True,
                    "detail": "This account needs a PIN reset before login. Contact an administrator.",
                },
            )
        if not _verify_pin(raw_pin, str(existing["pinHash"])):
            return JSONResponse(
                status_code=401,
                content={
                    "code": "INVALID_PIN",
                    "requiresPin": True,
                    "detail": "Invalid 4-digit PIN for this account.",
                },
            )

        existing["updatedAt"] = datetime.now().isoformat(timespec="seconds")
        store.save_all(db)

        token = _sign_customer_session(
            existing["id"],
            existing["compactPhone"],
            int(existing.get("sessionVersion", 0)),
        )
        body = {
            "ok": True,
            "authenticated": True,
            "customer": _sanitize_participant(existing),
            **_build_customer_tickets_payload(db, existing["compactPhone"]),
        }
        resp = JSONResponse(status_code=200, content=body)
        _set_customer_session_cookie(resp, token)
        return resp


@app.post("/api/admin/customer/reset-pin")
def reset_customer_pin_by_admin(request: Request, payload: AdminCustomerPinResetPayload):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")

    if not payload.identityVerified:
        raise HTTPException(
            status_code=400,
            detail="Confirm that the customer's identity was verified outside the app.",
        )

    clean_phone = normalize_ethio_phone(payload.phoneNumber)
    compact_phone = re.sub(r"\s+", "", clean_phone)
    if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
        raise HTTPException(
            status_code=400,
            detail="Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).",
        )
    new_pin = payload.newPin.strip()
    if not re.fullmatch(r"\d{4}", new_pin):
        raise HTTPException(status_code=400, detail="PIN must be exactly 4 digits.")

    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff or not staff["is_admin"]:
            raise HTTPException(status_code=403, detail="Admin access required.")

        participant = next(
            (p for p in db.get("participants", []) if p.get("compactPhone") == compact_phone),
            None,
        )
        if not participant:
            raise HTTPException(status_code=404, detail="No customer account found for that phone number.")

        participant["pinHash"] = _hash_pin(new_pin)
        participant["sessionVersion"] = int(participant.get("sessionVersion", 0)) + 1
        participant["updatedAt"] = datetime.now().isoformat(timespec="seconds")
        append_operator_audit_log(
            db,
            action="CUSTOMER_PIN_RESET",
            actor_email=staff["email"],
            actor_role="admin",
            summary=f"Reset customer PIN for {mask_phone_number(clean_phone)} after external identity verification.",
        )
        store.save_all(db)
        return {
            "ok": True,
            "maskedPhone": mask_phone_number(clean_phone),
            "detail": "PIN reset successfully. Existing customer sessions were revoked.",
        }


@app.post("/api/admin/customer/deactivate")
def deactivate_customer_account(request: Request, payload: AdminCustomerDisablePayload):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")

    clean_phone = normalize_ethio_phone(payload.phoneNumber)
    compact_phone = re.sub(r"\s+", "", clean_phone)
    if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
        raise HTTPException(status_code=400, detail="Enter a valid Ethiopian mobile number.")

    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff or not staff["is_admin"]:
            raise HTTPException(status_code=403, detail="Admin access required.")

        participant = next(
            (p for p in db.get("participants", []) if p.get("compactPhone") == compact_phone),
            None,
        )
        if not participant:
            raise HTTPException(status_code=404, detail="Customer account not found.")
        if participant.get("disabledAt") or participant.get("disabled"):
            return {
                "ok": True,
                "alreadyDisabled": True,
                "maskedPhone": participant.get("maskedPhone") or mask_phone_number(clean_phone),
                "detail": "Customer account is already disabled.",
            }

        now = datetime.now(timezone.utc).isoformat()
        participant["disabledAt"] = now
        participant["sessionVersion"] = int(participant.get("sessionVersion", 0)) + 1
        participant["updatedAt"] = now
        append_operator_audit_log(
            db,
            action="CUSTOMER_ACCOUNT_DISABLED",
            actor_email=staff["email"],
            actor_role="admin",
            summary=f"Disabled customer account for {mask_phone_number(clean_phone)}; ticket orders and payment history were preserved.",
        )
        store.save_all(db)
        return {
            "ok": True,
            "alreadyDisabled": False,
            "maskedPhone": participant.get("maskedPhone") or mask_phone_number(clean_phone),
            "detail": "Customer account disabled. Existing ticket orders and payment history were preserved.",
        }


@app.post("/api/customer/logout")
def logout_customer_account(request: Request):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")
    resp = JSONResponse(content={"ok": True, "authenticated": False})
    _clear_customer_session_cookie(resp)
    return resp


@app.get("/api/customer/messages")
def get_customer_messages(request: Request):
    sess = _verify_customer_session_cookie(request)
    if not sess:
        return JSONResponse(
            status_code=401,
            content={"code": "AUTH_REQUIRED", "detail": "Please login or register to view your messages."},
        )
    db = store.get_all()
    participant = next(
        (
            p
            for p in db.get("participants", [])
            if p.get("compactPhone") == sess["phone"] or p.get("id") == sess["sub"]
        ),
        None,
    )
    if not participant:
        resp = JSONResponse(
            status_code=401,
            content={"code": "AUTH_REQUIRED", "detail": "Please login or register to view your messages."},
        )
        _clear_customer_session_cookie(resp)
        return resp
    messages = _customer_messages_for_phone(db, participant["compactPhone"])
    return {"messages": messages, "unreadCount": sum(1 for m in messages if not m.get("read"))}


@app.post("/api/customer/messages/read")
async def mark_customer_messages_read(request: Request):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")
    sess = _verify_customer_session_cookie(request)
    if not sess:
        return JSONResponse(
            status_code=401,
            content={"code": "AUTH_REQUIRED", "detail": "Please login or register first."},
        )
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}
    message_id = str(body.get("messageId") or "").strip()
    mark_all = bool(body.get("markAll") or body.get("all"))

    with ORDER_TX_LOCK:
        db = store.get_all()
        participant = next(
            (
                p
                for p in db.get("participants", [])
                if p.get("compactPhone") == sess["phone"] or p.get("id") == sess["sub"]
            ),
            None,
        )
        if not participant:
            resp = JSONResponse(
                status_code=401,
                content={"code": "AUTH_REQUIRED", "detail": "Please login or register first."},
            )
            _clear_customer_session_cookie(resp)
            return resp
        changed = False
        for msg in db.get("customer_messages", []):
            if normalize_phone_key(msg.get("recipientPhone")) != participant["compactPhone"]:
                continue
            if mark_all or (message_id and msg.get("id") == message_id):
                if not msg.get("read"):
                    msg["read"] = True
                    changed = True
        for notification in db.get("customer_notifications", []):
            if normalize_phone_key(notification.get("recipientPhone")) != participant["compactPhone"]:
                continue
            if notification.get("inAppStatus") != "DELIVERED":
                continue
            if mark_all or (message_id and notification.get("id") == message_id):
                if not notification.get("read"):
                    notification["read"] = True
                    notification["readAt"] = datetime.now(timezone.utc).isoformat()
                    changed = True
        if changed:
            store.save_all(db)
        messages = _customer_messages_for_phone(db, participant["compactPhone"])
        return {
            "ok": True,
            "messages": messages,
            "unreadCount": sum(1 for m in messages if not m.get("read")),
        }


@app.get("/api/admin/notifications")
def list_admin_notifications(request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")
    campaigns = sorted(
        db.get("admin_notifications", []),
        key=lambda item: str(item.get("createdAt") or ""),
        reverse=True,
    )
    serialized = [
        _notification_campaign_for_admin(db, campaign)
        for campaign in campaigns
    ]
    summary = {
        "campaigns": len(campaigns),
        "sent": sum(1 for item in campaigns if item.get("status") == "SENT"),
        "scheduled": sum(1 for item in campaigns if item.get("status") == "SCHEDULED"),
        "failed": sum(1 for item in campaigns if item.get("status") == "FAILED"),
        "targeted": sum(int(item["metrics"]["totalTargeted"]) for item in serialized),
        "delivered": sum(int(item["metrics"]["delivered"]) for item in serialized),
        "failedRecipients": sum(int(item["metrics"]["failed"]) for item in serialized),
        "read": sum(int(item["metrics"]["read"]) for item in serialized),
    }
    return {
        "notifications": serialized,
        "summary": summary,
        "deliveryNote": "SMS delivery counts reflect gateway acceptance; carrier delivery receipts are not connected.",
    }


@app.post("/api/admin/notifications")
def create_admin_notification(
    payload: AdminNotificationCreatePayload,
    request: Request,
    background_tasks: BackgroundTasks,
):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")

    title = payload.title.strip()
    body = payload.body.strip()
    if not title or not body:
        raise HTTPException(status_code=422, detail="Title and message body are required.")

    scheduled_at = (
        _parse_notification_schedule(payload.scheduledAt)
        if payload.sendMode == "SCHEDULED"
        else datetime.now(timezone.utc)
    )
    scheduled_iso = scheduled_at.isoformat()

    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff or not staff["is_admin"]:
            raise HTTPException(status_code=403, detail="Admin access required.")

        members = _build_notification_members(db)
        member_map = {str(member["id"]): member for member in members}
        if payload.audienceType == "ALL":
            targets = members
        else:
            requested_ids = list(dict.fromkeys(str(value).strip() for value in payload.participantIds if str(value).strip()))
            if not requested_ids:
                raise HTTPException(status_code=422, detail="Select at least one registered member.")
            if any(member_id not in member_map for member_id in requested_ids):
                raise HTTPException(status_code=422, detail="One or more selected members are no longer active.")
            targets = [member_map[member_id] for member_id in requested_ids]
        if not targets:
            raise HTTPException(status_code=409, detail="There are no active registered members to notify.")

        now = datetime.now(timezone.utc).isoformat()
        notification_id = f"NTF-{uuid.uuid4().hex[:16].upper()}"
        campaign = {
            "id": notification_id,
            "title": title,
            "body": body,
            "channel": payload.channel,
            "audienceType": payload.audienceType,
            "targetDescription": (
                f"All active registered members ({len(targets)})"
                if payload.audienceType == "ALL"
                else f"{len(targets)} selected member{'s' if len(targets) != 1 else ''}"
            ),
            "targetCount": len(targets),
            "status": "QUEUED" if payload.sendMode == "NOW" else "SCHEDULED",
            "sendMode": payload.sendMode,
            "scheduledAt": scheduled_iso,
            "createdAt": now,
            "createdBy": staff["email"],
        }
        in_app_status = "PENDING" if payload.channel in ("In-App", "Both") else "NONE"
        sms_status = "PENDING" if payload.channel in ("SMS (+251)", "Both") else "NONE"
        recipient_rows = [
            {
                "id": f"CNT-{uuid.uuid4().hex[:16].upper()}",
                "notificationId": notification_id,
                "recipientParticipantId": member["id"],
                "recipientPhone": member["phoneNumber"],
                "participantName": member["name"],
                "title": title,
                "body": body,
                "channel": payload.channel,
                "inAppStatus": in_app_status,
                "smsStatus": sms_status,
                "createdAt": now,
                "read": False,
            }
            for member in targets
        ]
        db.setdefault("admin_notifications", []).insert(0, campaign)
        db.setdefault("customer_notifications", []).extend(recipient_rows)
        append_operator_audit_log(
            db,
            action="ADMIN_NOTIFICATION_CREATED",
            actor_email=staff["email"],
            actor_role="admin",
            summary=f"Created notification {notification_id} for {campaign['targetDescription']} via {payload.channel}.",
        )
        store.save_all(db)
        result = _notification_campaign_for_admin(db, campaign)

    if payload.sendMode == "NOW":
        background_tasks.add_task(_dispatch_admin_notification_campaign, notification_id)
    return JSONResponse(status_code=201, content={"ok": True, "notification": result})


@app.delete("/api/admin/notifications/{notification_id}")
def cancel_scheduled_admin_notification(notification_id: str, request: Request):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")
    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff or not staff["is_admin"]:
            raise HTTPException(status_code=403, detail="Admin access required.")
        campaign = next(
            (item for item in db.get("admin_notifications", []) if item.get("id") == notification_id),
            None,
        )
        if not campaign:
            raise HTTPException(status_code=404, detail="Notification campaign not found.")
        if campaign.get("status") != "SCHEDULED":
            raise HTTPException(status_code=409, detail="Only a scheduled notification can be cancelled before dispatch.")
        campaign["status"] = "CANCELLED"
        campaign["cancelledAt"] = datetime.now(timezone.utc).isoformat()
        append_operator_audit_log(
            db,
            action="ADMIN_NOTIFICATION_CANCELLED",
            actor_email=staff["email"],
            actor_role="admin",
            summary=f"Cancelled scheduled notification {notification_id} before dispatch.",
        )
        store.save_all(db)
        return {"ok": True, "notification": _notification_campaign_for_admin(db, campaign)}


@app.get("/api/operator/notifications")
def get_operator_notifications(request: Request):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")
    filtered = _filter_operator_notifications(db, staff)
    return {
        "notifications": filtered[:100],
        "unreadCount": sum(1 for n in filtered if not n.get("read")),
    }


@app.post("/api/operator/notifications/read")
async def mark_operator_notifications_read(request: Request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}
    notification_id = str(body.get("notificationId") or "").strip()
    mark_all = bool(body.get("markAll"))

    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff:
            raise HTTPException(status_code=401, detail="Unauthorized.")
        email = str(staff.get("email") or "").strip().lower()
        changed = False
        for n in db.get("operator_notifications", []):
            op_email = str(n.get("operatorEmail") or "").strip().lower()
            allowed = (
                staff.get("is_admin")
                or n.get("type") == "CUSTOMER_REGISTERED"
                or not op_email
                or op_email == email
            )
            if not allowed:
                continue
            if mark_all or (notification_id and n.get("id") == notification_id):
                if not n.get("read"):
                    n["read"] = True
                    changed = True
        if changed:
            store.save_all(db)
        filtered = _filter_operator_notifications(db, staff)
        return {
            "ok": True,
            "notifications": filtered[:100],
            "unreadCount": sum(1 for n in filtered if not n.get("read")),
        }


@app.post("/api/register-phone")
def register_phone_direct(payload: PhoneRegisterPayload):
    clean_phone = normalize_ethio_phone(payload.phoneNumber)
    compact_phone = re.sub(r"\s+", "", clean_phone)
    country = payload.country.strip()
    if not 2 <= len(country) <= 80:
        raise HTTPException(status_code=400, detail="Enter a valid Country / Region.")
    region = payload.region.strip() or "Addis Ababa"
    if region not in ETHIOPIAN_REGIONS:
        raise HTTPException(status_code=400, detail="Select a valid Ethiopian region.")
    if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
        raise HTTPException(
            status_code=400,
            detail="Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).",
        )

    with ORDER_TX_LOCK:
        db = store.get_all()
        participant = _upsert_registered_participant(
            db,
            clean_phone=clean_phone,
            compact_phone=compact_phone,
            participant_name=payload.participantName or "",
            country=country,
            region=region,
        )
        store.save_all(db)

    return {
        "ok": True,
        "registered": True,
        "verified": True,
        "phoneNumber": clean_phone,
        "maskedPhone": participant["maskedPhone"],
        "participantName": participant.get("participantName", ""),
        "region": participant.get("region", region),
        "registrationToken": _issue_registration_token(compact_phone),
    }


@app.get("/api/lotteries/{lottery_id}/availability")
def get_lottery_availability(lottery_id: str):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    lottery = next((l for l in db["lotteries"] if l["id"] == lottery_id), None)
    if (
        not lottery
        or lottery.get("status", "active") != "active"
        or not _is_customer_visible_lottery(lottery)
    ):
        raise HTTPException(status_code=404, detail="Lottery not found.")
    cap = min(int(lottery.get("totalTickets", MAX_PARTICIPANTS_PER_LOTTERY)), MAX_PARTICIPANTS_PER_LOTTERY)
    grid_total = min(cap, TICKET_GRID_MAX)
    sold = int(lottery.get("ticketsSold", 0))
    pending_nums = get_pending_ticket_numbers(db, lottery_id)
    return {
        "lotteryId": lottery_id,
        "totalTickets": cap,
        "gridTotal": grid_total,
        "ticketsSold": sold,
        "pendingCount": len(pending_nums),
        "remaining": max(0, cap - sold),
        "serviceFeeEtb": get_lottery_service_fee_etb(lottery),
        "requireFullSoldBeforeDraw": bool(lottery.get("requireFullSoldBeforeDraw", False)),
        "permitNumber": lottery.get("permitNumber", ""),
        "inspectionLocation": lottery.get("inspectionLocation") or lottery.get("location", ""),
        "takenCombinations": sorted(get_taken_combinations(db, lottery_id)),
        "pendingCombinations": sorted(get_pending_combinations(db, lottery_id)),
        "takenTicketNumbers": sorted(get_taken_ticket_numbers(db, lottery_id)),
        "pendingTicketNumbers": sorted(pending_nums),
    }


@app.get("/api/live-draw/showcase")
def get_live_draw_showcase():
    db = store.get_all()
    return _build_live_draw_showcase(db)


@app.post("/api/draws/verify")
def verify_draw_combination(payload: DrawVerifyPayload):
    db = store.get_all()
    try:
        return verify_combination_against_pool(db, payload.lotteryId, payload.combination)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/draws/lock")
def lock_draw_pool(request: Request, payload: DrawPoolLockPayload):
    with ORDER_TX_LOCK:
        db = store.get_all()
        expired_cleaned = cleanup_expired_pending_orders(db)
        if expired_cleaned:
            store.save_all(db)
        staff = _current_staff_user(request, db)
        if not staff:
            raise HTTPException(status_code=401, detail="Unauthorized.")
        lottery = next((l for l in db["lotteries"] if l["id"] == payload.lotteryId), None)
        if not lottery:
            raise HTTPException(status_code=404, detail="Lottery not found.")
        if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
            raise HTTPException(status_code=403, detail="Forbidden.")
        if lottery.get("status") == "drawn":
            raise HTTPException(status_code=409, detail="Draw already completed for this lottery.")

        pending_count = sum(
            1 for order in db.get("orders", [])
            if order.get("lotteryId") == lottery["id"] and is_pending_order(order)
        )
        if pending_count:
            raise HTTPException(
                status_code=409,
                detail=f"Cannot lock ticket pool: {pending_count} unreviewed Pending order(s) remain. Approve or reject them first.",
            )
        cap = min(max(1, int(lottery.get("totalTickets", MAX_PARTICIPANTS_PER_LOTTERY))), MAX_PARTICIPANTS_PER_LOTTERY)
        sold = int(lottery.get("ticketsSold", 0) or 0)
        if bool(lottery.get("requireFullSoldBeforeDraw", False)) and sold < cap:
            raise HTTPException(
                status_code=409,
                detail=f"Draw locked: {sold:,} / {cap:,} tickets sold. All {cap:,} tickets must be sold first.",
            )

        existing_lock = db.setdefault("draw_locks", {}).get(lottery["id"])
        if existing_lock and existing_lock.get("status") == "locked":
            return {
                "lockId": existing_lock["lockId"],
                "lotteryId": lottery["id"],
                "vehicle": lottery["name"],
                "lockedAt": existing_lock["lockedAt"],
                "lockedParticipantCount": len(existing_lock.get("entries", [])),
                "participants": [
                    {
                        "ticketId": item["ticketId"],
                        "combination": item["combination"],
                        "ticketNumber": item.get("ticketNumber", ""),
                        "participantName": item["participantName"],
                        "maskedPhone": item["maskedPhone"],
                        "country": item.get("country", ""),
                    }
                    for item in existing_lock.get("entries", [])
                ],
            }

        entries = get_eligible_registered_tickets(db, lottery["id"])
        if not entries:
            raise HTTPException(status_code=400, detail="No eligible confirmed paid tickets remain for this draw.")
        locked_at = datetime.now(timezone.utc).isoformat()
        lock_record = {
            "lockId": secrets.token_urlsafe(24),
            "lotteryId": lottery["id"],
            "lockedAt": locked_at,
            "actorEmail": staff["email"],
            "status": "locked",
            "entries": entries,
            "usedTicketIds": [],
        }
        db["draw_locks"][lottery["id"]] = lock_record
        append_operator_audit_log(
            db,
            action="DRAW_POOL_LOCKED",
            actor_email=staff["email"],
            actor_role="admin" if staff["is_admin"] else "operator",
            lottery_id=lottery["id"],
            summary=f"Locked {len(entries):,} confirmed paid tickets for {lottery['name']}.",
            details=f"lockedAt={locked_at}",
        )
        store.save_all(db)
        return {
            "lockId": lock_record["lockId"],
            "lotteryId": lottery["id"],
            "vehicle": lottery["name"],
            "lockedAt": locked_at,
            "lockedParticipantCount": len(entries),
            "participants": [
                {
                    "ticketId": item["ticketId"],
                    "combination": item["combination"],
                    "ticketNumber": item.get("ticketNumber", ""),
                    "participantName": item["participantName"],
                    "maskedPhone": item["maskedPhone"],
                    "country": item.get("country", ""),
                }
                for item in entries
            ],
        }


@app.get("/api/telebirr/config")
def get_telebirr_config():
    return {
        "sandboxMode": _is_telebirr_sandbox_effective(),
        "merchantName": "Tsegaye Car Lottery",
        "gatewayMode": "SANDBOX" if _is_telebirr_sandbox_effective() else "LIVE",
        "receivingAccounts": _get_receiving_accounts(),
    }


@app.get("/api/receipts/{filename}")
def get_uploaded_receipt(filename: str):
    clean_name = (filename or "").strip()
    if not RECEIPT_FILENAME_RE.fullmatch(clean_name) or ".." in clean_name or "/" in clean_name or "\\" in clean_name:
        raise HTTPException(status_code=400, detail="Invalid receipt filename.")
    resolved = (RECEIPTS_DIR / clean_name).resolve()
    if resolved.parent != RECEIPTS_DIR:
        raise HTTPException(status_code=400, detail="Invalid receipt path.")
    if not resolved.is_file():
        raise HTTPException(status_code=404, detail="Receipt file not found.")
    data = resolved.read_bytes()
    detected = _inspect_receipt_magic_bytes(data)
    if not detected:
        raise HTTPException(status_code=415, detail="Unsupported receipt image format.")
    _, mime_type = detected
    return Response(
        content=data,
        media_type=mime_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    )


@app.post("/api/orders")
async def create_ticket_order(
    request: Request,
    ethio_car_lottery_lang: str | None = Cookie(default=None),
):
    if not _verify_origin_host_if_present(request):
        raise HTTPException(status_code=403, detail="Invalid request origin.")

    sess = _verify_customer_session_cookie(request)
    if not sess:
        return JSONResponse(
            status_code=401,
            content={
                "code": "AUTH_REQUIRED",
                "detail": "Please login or register to select and buy tickets.",
            },
        )
    db_auth = store.get_all()
    auth_participant = next(
        (
            p
            for p in db_auth.get("participants", [])
            if p.get("compactPhone") == sess["phone"] or p.get("id") == sess["sub"]
        ),
        None,
    )
    if not auth_participant:
        resp = JSONResponse(
            status_code=401,
            content={
                "code": "AUTH_REQUIRED",
                "detail": "Please login or register to select and buy tickets.",
            },
        )
        _clear_customer_session_cookie(resp)
        return resp

    lang = _resolve_lang(request, ethio_car_lottery_lang)
    content_type = (request.headers.get("content-type") or "").lower()

    validated_receipt: tuple[bytes, str, str, str, int] | None = None
    if "multipart/form-data" in content_type:
        form = await request.form()
        lottery_id = str(form.get("lotteryId") or "").strip()
        participant_name = str(form.get("participantName") or auth_participant.get("participantName") or "").strip()
        raw_phone = str(form.get("phoneNumber") or auth_participant.get("phoneNumber") or "").strip()
        raw_region = str(form.get("region") or auth_participant.get("region") or "Addis Ababa").strip()
        raw_tickets = _parse_string_array_field(form.get("ticketNumbers"))
        sender_account = str(form.get("senderAccountNumber") or "").strip()[:80]
        raw_channel = str(form.get("paymentChannel") or "Telebirr").strip()
        payment_channel = "CBE" if raw_channel == "CBE" else "Telebirr"
        normalized_tx_ref = normalize_transaction_ref(form.get("transactionRef") or form.get("telebirrRef") or "")
        agent_code = re.sub(r"[^A-Za-z0-9_\-]", "", str(form.get("agentCode") or "").strip())[:64]
        uploaded = form.get("paymentReceipt")
        if uploaded is not None and hasattr(uploaded, "read"):
            raw_bytes = await uploaded.read()
            if len(raw_bytes) > 0:
                if len(raw_bytes) > MAX_RECEIPT_SIZE_BYTES:
                    raise HTTPException(
                        status_code=400,
                        detail="Payment receipt image must be 10MB or smaller.",
                    )
                detected = _inspect_receipt_magic_bytes(raw_bytes)
                if not detected:
                    raise HTTPException(
                        status_code=400,
                        detail="Invalid proof of payment file. Only PNG or JPG/JPEG images up to 10MB are accepted.",
                    )
                ext, mime_type = detected
                orig_name = _sanitize_original_filename(getattr(uploaded, "filename", "receipt" + ext))
                validated_receipt = (raw_bytes, ext, mime_type, orig_name, len(raw_bytes))
    else:
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid order JSON payload.") from exc
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="Invalid order payload.")
        lottery_id = str(body.get("lotteryId") or "").strip()
        participant_name = str(body.get("participantName") or auth_participant.get("participantName") or "").strip()
        raw_phone = str(body.get("phoneNumber") or auth_participant.get("phoneNumber") or "").strip()
        raw_region = str(body.get("region") or auth_participant.get("region") or "Addis Ababa").strip()
        raw_tickets = _parse_string_array_field(body.get("ticketNumbers"))
        sender_account = str(body.get("senderAccountNumber") or "").strip()[:80]
        raw_channel = str(body.get("paymentChannel") or "Telebirr").strip()
        payment_channel = "CBE" if raw_channel == "CBE" else "Telebirr"
        normalized_tx_ref = normalize_transaction_ref(body.get("transactionRef") or body.get("telebirrRef") or "")
        agent_code = re.sub(r"[^A-Za-z0-9_\-]", "", str(body.get("agentCode") or "").strip())[:64]

    if not normalized_tx_ref or not re.fullmatch(r"[A-Z0-9_\-./]{3,64}", normalized_tx_ref):
        raise HTTPException(
            status_code=400,
            detail="Transaction Reference / ID is required (e.g., Telebirr DET... or CBE FT...).",
        )

    with ORDER_TX_LOCK:
        db = store.get_all()
        cleanup_expired_pending_orders(db)

        if is_duplicate_active_transaction_ref(db, normalized_tx_ref):
            return JSONResponse(
                status_code=409,
                content={
                    "code": "DUPLICATE_TRANSACTION_REF",
                    "detail": f'Transaction Reference "{normalized_tx_ref}" has already been submitted for an active Pending or confirmed Sold order.',
                },
            )

        lottery = next((l for l in db["lotteries"] if l["id"] == lottery_id), None)
        if (
            not lottery
            or lottery.get("status", "active") != "active"
            or not _is_customer_visible_lottery(lottery)
        ):
            raise HTTPException(status_code=404, detail="Active lottery not found.")

        clean_participant_name = participant_name.strip()
        if len(clean_participant_name) < 2:
            raise HTTPException(
                status_code=400,
                detail="Participant full name is required (at least 2 characters).",
            )

        clean_phone = normalize_ethio_phone(raw_phone)
        compact_phone = re.sub(r"\s+", "", clean_phone)
        if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
            raise HTTPException(
                status_code=400,
                detail="Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).",
            )
        if compact_phone != auth_participant["compactPhone"]:
            raise HTTPException(
                status_code=403,
                detail="Submitted phone number must match your signed-in account.",
            )
        if raw_region not in ETHIOPIAN_REGIONS:
            raise HTTPException(status_code=400, detail="Select a valid Ethiopian region.")

        _upsert_registered_participant(
            db,
            clean_phone=clean_phone,
            compact_phone=compact_phone,
            participant_name=clean_participant_name,
            region=raw_region,
        )

        qty = len(raw_tickets)
        if qty < 1:
            raise HTTPException(status_code=400, detail="Select at least 1 ticket number.")

        cap = min(int(lottery.get("totalTickets", MAX_PARTICIPANTS_PER_LOTTERY)), MAX_PARTICIPANTS_PER_LOTTERY)
        grid_total = min(cap, TICKET_GRID_MAX)
        canonical_tickets: list[str] = []
        resolved_index_numbers: list[str] = []
        seen_in_order: set[str] = set()
        sold_ticket_nums = compute_grid_sold_ticket_numbers(db, lottery)
        pending_ticket_nums = get_pending_ticket_numbers(db, lottery["id"])

        for raw_entry in raw_tickets:
            ticket_num = parse_ticket_number_001_to_2000(raw_entry)
            if not ticket_num or int(ticket_num) > grid_total:
                raise HTTPException(
                    status_code=400,
                    detail=f"Select valid ticket numbers between 0001 and {format_ticket_number3(grid_total)}.",
                )
            if ticket_num in seen_in_order:
                raise HTTPException(
                    status_code=400,
                    detail=f"Duplicate ticket number in your order: #{ticket_num}.",
                )
            if ticket_num in sold_ticket_nums:
                raise HTTPException(
                    status_code=400,
                    detail=f"Ticket #{ticket_num} is already sold. Please select another.",
                )
            if ticket_num in pending_ticket_nums:
                raise HTTPException(
                    status_code=400,
                    detail=f"Ticket #{ticket_num} is currently pending payment. Please select another.",
                )
            seen_in_order.add(ticket_num)
            canonical_tickets.append(ticket_num)
            resolved_index_numbers.append(ticket_num)

        remaining = max(0, cap - int(lottery.get("ticketsSold", 0)))
        if qty > remaining:
            raise HTTPException(
                status_code=400,
                detail=f"Participant cap ({cap:,}) exceeded. Only {remaining} participant slot(s) remaining.",
            )

        receipt_fields: dict[str, Any] = {}
        if validated_receipt is not None:
            raw_bytes, ext, mime_type, orig_name, size_bytes = validated_receipt
            receipt_sha256 = hashlib.sha256(raw_bytes).hexdigest()
            duplicate_order_ids = [
                o["id"]
                for o in db.get("orders", [])
                if o.get("receiptSha256") and o.get("receiptSha256") == receipt_sha256
            ]
            RECEIPTS_DIR.mkdir(parents=True, exist_ok=True)
            stored_filename = f"receipt-{uuid.uuid4()}{ext}"
            dest_path = (RECEIPTS_DIR / stored_filename).resolve()
            if dest_path.parent != RECEIPTS_DIR:
                raise HTTPException(status_code=500, detail="Failed to store payment receipt safely.")
            dest_path.write_bytes(raw_bytes)
            receipt_fields = {
                "receiptUrl": f"/api/receipts/{stored_filename}",
                "receiptFilename": orig_name,
                "receiptMimeType": mime_type,
                "receiptSizeBytes": size_bytes,
                "receiptSha256": receipt_sha256,
                "duplicateReceiptImage": len(duplicate_order_ids) > 0,
            }
            if duplicate_order_ids:
                receipt_fields["duplicateReceiptOrderIds"] = duplicate_order_ids[:10]

        # Server-authoritative per-lottery service fee calculation
        per_ticket_fee = get_lottery_service_fee_etb(lottery)
        service_fee = qty * per_ticket_fee
        total_paid = (qty * lottery["ticketPriceEtb"]) + service_fee

        order_num = random.randint(10000, 99999)
        order_id = f"ORD-{order_num}"
        prepay_id = f"TB-PREPAY-{order_num}-{random.randint(1000, 9999)}"
        ticket_ids = [f"TKT-{order_num}-{idx + 1}" for idx in range(qty)]
        purchased_at = datetime.now().strftime("%b %d, %Y · %H:%M")
        now_ms = int(time.time() * 1000)
        expires_at_iso = datetime.fromtimestamp(
            time.time() + PENDING_HOLD_TTL_SECONDS, tz=timezone.utc
        ).isoformat()

        record: dict[str, Any] = {
            "id": order_id,
            "lotteryId": lottery["id"],
            "operatorEmail": lottery.get("operatorEmail", PRIMARY_ADMIN_EMAIL),
            "participantName": clean_participant_name,
            "region": raw_region,
            "carName": lottery["name"],
            "drawDateDisplay": lottery["drawDateDisplay"],
            "ticketNumbers": canonical_tickets,
            "ticketIds": ticket_ids,
            "ticketPriceEtb": lottery["ticketPriceEtb"],
            "serviceFeeEtb": service_fee,
            "totalPaidEtb": total_paid,
            "phoneNumber": clean_phone,
            "maskedPhone": mask_phone_number(clean_phone),
            "prepayId": prepay_id,
            "telebirrRef": normalized_tx_ref,
            "transactionRef": normalized_tx_ref,
            "paymentChannel": payment_channel,
            "purchasedAtMs": now_ms,
            "expiresAtIso": expires_at_iso,
            "checkoutUrl": _build_telebirr_checkout_url(order_id, prepay_id, lang),
            "sandboxMode": _is_telebirr_sandbox_effective(),
            "purchasedAt": purchased_at,
            "paymentStatus": "PENDING",
            "status": "PENDING",
        }
        if agent_code:
            record["agentCode"] = agent_code
        if len(resolved_index_numbers) == qty:
            record["ticketIndexNumbers"] = resolved_index_numbers
        if sender_account:
            record["senderAccountNumber"] = sender_account
        record.update(receipt_fields)

        # Note: ticketsSold is NOT incremented until payment is confirmed.
        db["orders"].insert(0, record)
        append_operator_notification(
            db,
            notif_type="RECEIPT_SUBMITTED",
            title="New Ticket Receipt Submitted",
            message=(
                f"{clean_participant_name} submitted {payment_channel} Ref {normalized_tx_ref} for "
                + ", ".join(f"#{t}" for t in canonical_tickets)
                + f" ({total_paid:,} ETB)."
            ),
            participant_name=clean_participant_name,
            phone_number=clean_phone,
            masked_phone=mask_phone_number(clean_phone),
            lottery_id=lottery["id"],
            car_name=lottery["name"],
            order_id=order_id,
            ticket_numbers=canonical_tickets,
            total_paid_etb=total_paid,
            transaction_ref=normalized_tx_ref,
            payment_channel=payment_channel,
            operator_email=lottery.get("operatorEmail", PRIMARY_ADMIN_EMAIL),
        )
        store.save_all(db)
        return JSONResponse(status_code=201, content=record)


@app.post("/api/orders/{order_id}/approve")
def approve_ticket_order(order_id: str, request: Request):
    with ORDER_TX_LOCK:
        db = store.get_all()
        expired_cleaned = cleanup_expired_pending_orders(db)
        staff = _current_staff_user(request, db)
        if not staff:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=401, detail="Unauthorized.")

        order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
        if not order:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=404, detail="Order not found.")

        if not staff["is_admin"] and order.get("operatorEmail", "").strip().lower() != staff["email"]:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=403, detail="Forbidden for this order.")

        if str(order.get("status") or "").upper() == "CANCELLED":
            raise HTTPException(status_code=409, detail="Cancelled orders cannot be approved.")

        if is_paid_order(order):
            return {
                "ok": True,
                "idempotent": True,
                "alreadyPaid": True,
                "order": order,
                "smsReceipt": None,
            }

        if str(order.get("status", "")).upper() == "FAILED":
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(
                status_code=409,
                detail=order.get("rejectionReason") or "Rejected or expired orders cannot be approved.",
            )

        lottery = next((l for l in db["lotteries"] if l["id"] == order["lotteryId"]), None)
        if not lottery:
            raise HTTPException(status_code=404, detail="Lottery not found for order.")

        qty = len(order.get("ticketNumbers") or [])
        cap = min(int(lottery.get("totalTickets", MAX_PARTICIPANTS_PER_LOTTERY)), MAX_PARTICIPANTS_PER_LOTTERY)
        sold = int(lottery.get("ticketsSold", 0))
        if sold + qty > cap:
            raise HTTPException(
                status_code=409,
                detail=f"Participant cap ({cap:,}) reached before approval.",
            )

        taken_combos = get_taken_combinations(db, lottery["id"])
        taken_nums = get_taken_ticket_numbers(db, lottery["id"])
        for item in order.get("ticketNumbers") or []:
            ticket_num = parse_ticket_number_001_to_2000(item)
            if (ticket_num in taken_nums) if ticket_num else (item in taken_combos):
                raise HTTPException(
                    status_code=409,
                    detail=f"Ticket {display_combination(item)} was claimed by another paid order.",
                )

        if not order.get("telebirrRef") or str(order.get("telebirrRef")).startswith("TB-PEND-"):
            order["telebirrRef"] = f"TB-APR-{order['id'].removeprefix('ORD-')}"
        if not order.get("transactionRef"):
            order["transactionRef"] = order["telebirrRef"]
        order["paymentStatus"] = "PAID"
        order["status"] = "PAID"
        order["paidAt"] = datetime.now().strftime("%b %d, %Y · %H:%M")
        order["approvedAt"] = datetime.now(timezone.utc).isoformat()

        lottery["ticketsSold"] = min(cap, sold + qty)

        # Automatic SMS notifications are NOT sent on manual receipt approval.
        resolve_operator_notifications_for_order(db, order["id"])
        approved_labels = ", ".join(
            f"#{parse_ticket_number_001_to_2000(t)}"
            if parse_ticket_number_001_to_2000(t)
            else display_combination(t)
            for t in (order.get("ticketNumbers") or [])
        )
        append_customer_message(
            db,
            msg_type="ORDER_APPROVED",
            recipient_phone=str(order.get("phoneNumber") or ""),
            participant_name=str(order.get("participantName") or "Buyer"),
            lottery_id=str(order.get("lotteryId") or ""),
            car_name=str(order.get("carName") or ""),
            order_id=str(order.get("id") or ""),
            ticket_numbers=list(order.get("ticketNumbers") or []),
            total_paid_etb=int(order.get("totalPaidEtb", 0) or 0),
            title=f"Payment Approved · {order.get('carName', '')}",
            body=(
                f"Your payment ({order.get('paymentChannel', 'Telebirr')} · "
                f"{order.get('transactionRef') or order.get('telebirrRef')}) for "
                f"{int(order.get('totalPaidEtb', 0) or 0):,} ETB was approved. "
                f"Your ticket(s) {approved_labels} are now confirmed in the Ticket Order List."
            ),
        )
        append_operator_audit_log(
            db,
            action="ORDER_APPROVED",
            actor_email=staff["email"],
            actor_role="admin" if staff["is_admin"] else "operator",
            lottery_id=lottery["id"],
            order_id=order["id"],
            summary=(
                f"Approved {order['id']} ({order.get('paymentChannel', 'Telebirr')} · "
                f"{order.get('transactionRef') or order.get('telebirrRef')}) for "
                f"{order.get('participantName', '')} — {int(order.get('totalPaidEtb', 0)):,} ETB."
            ),
            details="Tickets: " + ", ".join(display_combination(c) for c in (order.get("ticketNumbers") or [])),
        )

        store.save_all(db)
        return {
            "ok": True,
            "idempotent": False,
            "alreadyPaid": False,
            "order": order,
            "smsReceipt": None,
            "ticketsSold": lottery["ticketsSold"],
        }


@app.post("/api/orders/{order_id}/reject")
async def reject_ticket_order(order_id: str, request: Request):
    rejection_reason = "Payment not received or incomplete — please pay the full amount including service fee and resubmit."
    try:
        raw_body = await request.body()
        if raw_body:
            parsed = json.loads(raw_body.decode("utf-8"))
            if isinstance(parsed, dict) and str(parsed.get("rejectionReason") or "").strip():
                rejection_reason = str(parsed.get("rejectionReason")).strip()[:500]
    except Exception:
        pass

    with ORDER_TX_LOCK:
        db = store.get_all()
        cleanup_expired_pending_orders(db)
        staff = _current_staff_user(request, db)
        if not staff:
            raise HTTPException(status_code=401, detail="Unauthorized.")

        order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
        if not order:
            raise HTTPException(status_code=404, detail="Order not found.")

        if not staff["is_admin"] and order.get("operatorEmail", "").strip().lower() != staff["email"]:
            raise HTTPException(status_code=403, detail="Forbidden for this order.")

        if str(order.get("status") or "").upper() == "CANCELLED":
            raise HTTPException(status_code=409, detail="Cancelled orders cannot be declined.")

        if is_paid_order(order):
            raise HTTPException(status_code=409, detail="Confirmed/paid orders cannot be rejected.")

        order["paymentStatus"] = "FAILED"
        order["status"] = "FAILED"
        order["rejectionReason"] = rejection_reason

        # Automatic SMS notifications are NOT sent on manual receipt decline.
        resolve_operator_notifications_for_order(db, order["id"])
        declined_labels = ", ".join(
            f"#{parse_ticket_number_001_to_2000(t)}"
            if parse_ticket_number_001_to_2000(t)
            else display_combination(t)
            for t in (order.get("ticketNumbers") or [])
        )
        append_customer_message(
            db,
            msg_type="ORDER_DECLINED",
            recipient_phone=str(order.get("phoneNumber") or ""),
            participant_name=str(order.get("participantName") or "Buyer"),
            lottery_id=str(order.get("lotteryId") or ""),
            car_name=str(order.get("carName") or ""),
            order_id=str(order.get("id") or ""),
            ticket_numbers=list(order.get("ticketNumbers") or []),
            total_paid_etb=int(order.get("totalPaidEtb", 0) or 0),
            title=f"Order Declined · {order.get('carName', '')}",
            reason=rejection_reason,
            body=(
                f"Your order {order.get('id', '')} for {declined_labels} was declined and "
                f"not added to the Ticket Order List. Reason: {rejection_reason}"
            ),
        )
        append_operator_audit_log(
            db,
            action="ORDER_REJECTED",
            actor_email=staff["email"],
            actor_role="admin" if staff["is_admin"] else "operator",
            lottery_id=order.get("lotteryId"),
            order_id=order.get("id"),
            summary=f"Declined {order.get('id')} ({order.get('participantName', '')}) — Reason: {rejection_reason}",
            details="Released tickets: " + ", ".join(display_combination(c) for c in (order.get("ticketNumbers") or [])),
        )
        store.save_all(db)
        return {"ok": True, "order": order}


@app.post("/api/admin/orders/{order_id}/cancel")
def cancel_ticket_order(order_id: str, request: Request):
    if not _verify_same_origin_ajax(request):
        raise HTTPException(status_code=403, detail="Invalid request origin or missing AJAX header.")

    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff or not staff["is_admin"]:
            raise HTTPException(status_code=403, detail="Admin access required.")

        order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
        if not order:
            raise HTTPException(status_code=404, detail="Order not found.")
        if str(order.get("status") or "").upper() == "CANCELLED":
            return {"ok": True, "idempotent": True, "order": order}

        was_paid = is_paid_order(order)
        if not was_paid and not is_pending_order(order):
            raise HTTPException(
                status_code=409,
                detail="Only pending or confirmed ticket orders can be cancelled.",
            )

        lottery = next(
            (item for item in db.get("lotteries", []) if item.get("id") == order.get("lotteryId")),
            None,
        )
        order_ticket_ids = {str(ticket_id) for ticket_id in order.get("ticketIds", []) if ticket_id}
        winning_ticket_ids = {
            str(record.get("winningTicketId") or "")
            for record in [*db.get("winners", []), *db.get("prizes", [])]
            if record.get("winningTicketId")
        }
        if (
            str(order.get("status") or "").lower() == "winner"
            or bool(order_ticket_ids & winning_ticket_ids)
            or bool(lottery and lottery.get("status") == "drawn")
        ):
            raise HTTPException(status_code=409, detail="Orders from completed draws cannot be cancelled.")

        previous_status = str(order.get("status") or "")
        quantity = len(order.get("ticketNumbers") or [])
        if was_paid and lottery:
            lottery["ticketsSold"] = max(0, int(lottery.get("ticketsSold", 0) or 0) - quantity)

        now = datetime.now(timezone.utc).isoformat()
        order["cancelledFromStatus"] = previous_status
        order["cancelledAt"] = now
        order["cancellationReason"] = (
            "Cancelled by administrator; tickets released. This action does not process a refund."
        )
        order["status"] = "CANCELLED"
        order["paymentStatus"] = "PAID" if was_paid else "CANCELLED"

        resolve_operator_notifications_for_order(db, order["id"])
        append_operator_audit_log(
            db,
            action="ORDER_CANCELLED",
            actor_email=staff["email"],
            actor_role="admin",
            lottery_id=order.get("lotteryId"),
            order_id=order.get("id"),
            summary=(
                f"Cancelled order {order['id']} and released {quantity} ticket(s); "
                "payment history retained and no refund processed."
            ),
            details="Released tickets: "
            + ", ".join(display_combination(ticket) for ticket in (order.get("ticketNumbers") or [])),
        )
        store.save_all(db)
        return {
            "ok": True,
            "idempotent": False,
            "order": order,
            "ticketsSold": lottery.get("ticketsSold") if lottery else None,
            "paymentRefunded": False,
        }


@app.post("/api/operator/offline-bookings")
def create_offline_cash_booking(request: Request, payload: OfflineCashBookingPayload):
    with ORDER_TX_LOCK:
        db = store.get_all()
        cleanup_expired_pending_orders(db)
        staff = _current_staff_user(request, db)
        if not staff:
            raise HTTPException(status_code=401, detail="Unauthorized.")

        lottery = next((l for l in db["lotteries"] if l["id"] == payload.lotteryId), None)
        if not lottery or lottery.get("status", "active") != "active":
            raise HTTPException(status_code=404, detail="Active lottery not found.")

        if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
            raise HTTPException(status_code=403, detail="Forbidden for this lottery.")

        region = payload.region.strip() or "Addis Ababa"
        if region not in ETHIOPIAN_REGIONS:
            raise HTTPException(status_code=400, detail="Select a valid Ethiopian region.")

        clean_name = payload.participantName.strip()[:120]
        if len(clean_name) < 2:
            raise HTTPException(status_code=400, detail="Buyer full name is required (at least 2 characters).")

        clean_phone = normalize_ethio_phone(payload.phoneNumber)
        compact_phone = re.sub(r"\s+", "", clean_phone)
        if not re.fullmatch(r"\+251[79]\d{8}", compact_phone):
            raise HTTPException(status_code=400, detail="Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).")

        raw_cash_ref = normalize_transaction_ref(payload.transactionRef or payload.cashReceiptRef or "")
        if raw_cash_ref and is_duplicate_active_transaction_ref(db, raw_cash_ref):
            raise HTTPException(
                status_code=409,
                detail=f'Reference "{raw_cash_ref}" is already used by another active or confirmed order.',
            )

        agent_code = re.sub(r"[^A-Za-z0-9_\-]", "", payload.agentCode.strip())[:64]

        cap = min(int(lottery.get("totalTickets", MAX_PARTICIPANTS_PER_LOTTERY)), MAX_PARTICIPANTS_PER_LOTTERY)
        grid_total = min(cap, TICKET_GRID_MAX)
        sold_nums = compute_grid_sold_ticket_numbers(db, lottery)
        pending_nums = get_pending_ticket_numbers(db, lottery["id"])

        canonical_tickets: list[str] = []
        seen: set[str] = set()
        for raw_entry in payload.ticketNumbers:
            t_num = parse_ticket_number_001_to_2000(raw_entry)
            if not t_num or int(t_num) > grid_total:
                raise HTTPException(
                    status_code=400,
                    detail=f"Select valid ticket numbers between 0001 and {format_ticket_number3(grid_total)}.",
                )
            if t_num in seen:
                raise HTTPException(status_code=400, detail=f"Duplicate ticket number: #{t_num}.")
            if t_num in sold_nums:
                raise HTTPException(status_code=400, detail=f"Ticket #{t_num} is already sold.")
            if t_num in pending_nums:
                raise HTTPException(status_code=400, detail=f"Ticket #{t_num} is currently pending payment.")
            seen.add(t_num)
            canonical_tickets.append(t_num)

        qty = len(canonical_tickets)
        sold_now = int(lottery.get("ticketsSold", 0) or 0)
        if sold_now + qty > cap:
            raise HTTPException(status_code=409, detail=f"Participant cap ({cap:,}) exceeded.")

        _upsert_registered_participant(
            db,
            clean_phone=clean_phone,
            compact_phone=compact_phone,
            participant_name=clean_name,
            region=region,
        )

        per_ticket_fee = get_lottery_service_fee_etb(lottery)
        service_fee = qty * per_ticket_fee
        total_paid = (qty * lottery["ticketPriceEtb"]) + service_fee
        order_num = random.randint(10000, 99999)
        order_id = f"ORD-CASH-{order_num}"
        cash_ref = raw_cash_ref or f"CASH-{order_num}"
        ticket_ids = [f"TKT-{order_num}-{idx + 1}" for idx in range(qty)]
        now_display = datetime.now().strftime("%b %d, %Y · %H:%M")
        now_iso = datetime.now(timezone.utc).isoformat()

        record: dict[str, Any] = {
            "id": order_id,
            "lotteryId": lottery["id"],
            "operatorEmail": lottery.get("operatorEmail") or staff["email"],
            "participantName": clean_name,
            "region": region,
            "carName": lottery["name"],
            "drawDateDisplay": lottery["drawDateDisplay"],
            "ticketNumbers": canonical_tickets,
            "ticketIds": ticket_ids,
            "ticketIndexNumbers": canonical_tickets,
            "ticketPriceEtb": lottery["ticketPriceEtb"],
            "serviceFeeEtb": service_fee,
            "totalPaidEtb": total_paid,
            "phoneNumber": clean_phone,
            "maskedPhone": mask_phone_number(clean_phone),
            "prepayId": cash_ref,
            "telebirrRef": cash_ref,
            "transactionRef": cash_ref,
            "paymentChannel": "Cash / In-Person",
            "purchasedAtMs": int(time.time() * 1000),
            "checkoutUrl": f"/telebirr/checkout/{order_id}",
            "sandboxMode": False,
            "purchasedAt": now_display,
            "paidAt": now_display,
            "approvedAt": now_iso,
            "paymentStatus": "PAID",
            "status": "PAID",
        }
        if agent_code:
            record["agentCode"] = agent_code

        lottery["ticketsSold"] = min(cap, sold_now + qty)
        db["orders"].insert(0, record)

        append_operator_audit_log(
            db,
            action="OFFLINE_CASH_BOOKING",
            actor_email=staff["email"],
            actor_role="admin" if staff["is_admin"] else "operator",
            lottery_id=lottery["id"],
            order_id=record["id"],
            summary=(
                f"Booked offline Cash / In-Person order {record['id']} for {clean_name} "
                f"({qty} ticket(s) · {total_paid:,} ETB)."
            ),
            details=(
                "Tickets: "
                + ", ".join(display_combination(c) for c in canonical_tickets)
                + (f" · Agent: {agent_code}" if agent_code else "")
            ),
        )
        store.save_all(db)
        return JSONResponse(status_code=201, content={"ok": True, "order": record, "ticketsSold": lottery["ticketsSold"]})


@app.get("/api/operator/audit-logs")
def list_operator_audit_logs(request: Request):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")
    all_logs = db.get("operator_audit_logs", [])
    if staff["is_admin"]:
        return {"logs": all_logs[:200]}
    assigned_ids = {
        l["id"]
        for l in db.get("lotteries", [])
        if str(l.get("operatorEmail") or "").strip().lower() == staff["email"]
    }
    filtered = [
        log
        for log in all_logs
        if str(log.get("actorEmail") or "").strip().lower() == staff["email"]
        or log.get("lotteryId") in assigned_ids
    ]
    return {"logs": filtered[:200]}


@app.get("/api/operator/financials")
def list_operator_financials(request: Request):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")
    return {
        "summaries": build_financial_summaries(
            db,
            None if staff["is_admin"] else staff["email"],
        )
    }


@app.get("/api/operator/lotteries/{lottery_id}/export.csv")
def export_lottery_participants_csv(lottery_id: str, request: Request):
    db = store.get_all()
    if cleanup_expired_pending_orders(db):
        store.save_all(db)
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")
    lottery = next((l for l in db["lotteries"] if l["id"] == lottery_id), None)
    if not lottery:
        raise HTTPException(status_code=404, detail="Lottery not found.")
    if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
        raise HTTPException(status_code=403, detail="Forbidden for this lottery.")

    header = [
        "Order ID",
        "Ticket Number",
        "Ticket ID",
        "Buyer Name",
        "Phone Number",
        "Payment Channel",
        "Transaction Ref",
        "Agent Referral Code",
        "Base Amount (ETB)",
        "Service Fee (ETB)",
        "Total Amount (ETB)",
        "Status",
        "Rejection Reason",
        "Submitted At",
        "Approved At",
    ]
    lines = [",".join(escape_csv_cell(col) for col in header)]
    for order in db.get("orders", []):
        if order.get("lotteryId") != lottery["id"]:
            continue
        nums = list(order.get("ticketNumbers") or [])
        ticket_ids = list(order.get("ticketIds") or [])
        qty = max(1, len(nums))
        per_base = int(order.get("ticketPriceEtb") or lottery["ticketPriceEtb"])
        per_fee = round(int(order.get("serviceFeeEtb") or 0) / qty)
        per_total = per_base + per_fee
        for idx, raw in enumerate(nums):
            t_num = parse_ticket_number_001_to_2000(raw) or str(raw)
            t_id = str(ticket_ids[idx]) if idx < len(ticket_ids) and ticket_ids[idx] else f"{order['id']}-{idx + 1}"
            row = [
                order.get("id", ""),
                t_num,
                t_id,
                order.get("participantName", ""),
                order.get("phoneNumber", ""),
                order.get("paymentChannel") or "Telebirr",
                order.get("transactionRef") or order.get("telebirrRef") or "",
                order.get("agentCode") or "",
                per_base,
                per_fee,
                per_total,
                order.get("status", ""),
                order.get("rejectionReason") or "",
                order.get("purchasedAt", ""),
                order.get("approvedAt") or order.get("paidAt") or "",
            ]
            lines.append(",".join(escape_csv_cell(c) for c in row))

    safe_slug = re.sub(r"[^a-zA-Z0-9_\-]", "-", lottery["id"])
    csv_body = "\ufeff" + "\r\n".join(lines)
    return Response(
        content=csv_body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="tsegaye-car-lottery-{safe_slug}-participants.csv"',
        },
    )


@app.get("/api/orders/{order_id}")
def get_order_detail(order_id: str):
    db = store.get_all()
    order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    sms_receipt = next(
        (s for s in db.get("sms_receipts", []) if s.get("orderId") == order_id),
        None,
    )
    return {"order": order, "smsReceipt": sms_receipt}


@app.get("/api/sms-receipts")
def list_sms_receipts():
    db = store.get_all()
    return {"receipts": db.get("sms_receipts", [])}


@app.post("/api/payments/telebirr/notify")
async def telebirr_payment_notify(request: Request):
    raw_body = await request.body()
    try:
        body = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception:
        body = {}
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Invalid JSON webhook payload.")

    if not _verify_telebirr_webhook_signature(request, raw_body, body):
        raise HTTPException(status_code=401, detail="Invalid Telebirr webhook signature.")

    order_id = str(body.get("merch_order_id") or body.get("orderId") or "").strip()
    if not order_id:
        raise HTTPException(status_code=400, detail="merch_order_id or orderId is required.")

    trade_status = str(body.get("trade_status") or body.get("status") or "Completed").strip().upper()
    if trade_status in ("FAILED", "CANCELLED", "EXPIRED"):
        with ORDER_TX_LOCK:
            db = store.get_all()
            order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
            if not order:
                raise HTTPException(status_code=404, detail="Order not found.")
            if str(order.get("status") or "").upper() == "CANCELLED":
                return {
                    "ok": True,
                    "idempotent": True,
                    "cancelled": True,
                    "order": order,
                    "smsReceipt": None,
                }
            if not is_paid_order(order):
                order["status"] = "FAILED"
                order["paymentStatus"] = "FAILED"
                store.save_all(db)
            return {"ok": True, "idempotent": False, "alreadyPaid": False, "order": order, "smsReceipt": None}

    with ORDER_TX_LOCK:
        db = store.get_all()
        order = next((o for o in db.get("orders", []) if o.get("id") == order_id), None)
        if not order:
            raise HTTPException(status_code=404, detail="Order not found.")

        if str(order.get("status") or "").upper() == "CANCELLED":
            if str(order.get("paymentStatus") or "").upper() != "PAID":
                final_ref = str(
                    body.get("trans_id")
                    or body.get("payment_order_id")
                    or body.get("telebirrRef")
                    or f"TB-{random.randint(100000000, 999999999)}"
                ).strip()
                order["telebirrRef"] = final_ref
                order["transactionRef"] = final_ref
                order["paymentStatus"] = "PAID"
                order["paidAt"] = datetime.now().strftime("%b %d, %Y · %H:%M")
                append_operator_audit_log(
                    db,
                    action="CANCELLED_ORDER_PAYMENT_SETTLED",
                    actor_email="system@tsegayecarlottery.com",
                    actor_role="system",
                    lottery_id=order.get("lotteryId"),
                    order_id=order.get("id"),
                    summary=f"Payment settled for cancelled order {order.get('id')}; no tickets were reissued.",
                )
                store.save_all(db)
            return {
                "ok": True,
                "idempotent": True,
                "cancelled": True,
                "order": order,
                "smsReceipt": None,
            }

        existing_sms = next(
            (s for s in db.get("sms_receipts", []) if s.get("orderId") == order_id),
            None,
        )

        # Idempotent: already PAID orders return 200 without double-counting or duplicate SMS
        if is_paid_order(order):
            return {
                "ok": True,
                "idempotent": True,
                "alreadyPaid": True,
                "order": order,
                "smsReceipt": existing_sms,
            }

        lottery = next((l for l in db["lotteries"] if l["id"] == order["lotteryId"]), None)
        if not lottery:
            raise HTTPException(status_code=404, detail="Lottery not found for order.")

        qty = len(order.get("ticketNumbers") or [])
        cap = min(int(lottery.get("totalTickets", MAX_PARTICIPANTS_PER_LOTTERY)), MAX_PARTICIPANTS_PER_LOTTERY)
        sold = int(lottery.get("ticketsSold", 0))
        if sold + qty > cap:
            raise HTTPException(
                status_code=409,
                detail=f"Participant cap ({cap:,}) reached before payment completed.",
            )

        taken_combos = get_taken_combinations(db, lottery["id"])
        taken_nums = get_taken_ticket_numbers(db, lottery["id"])
        for item in order.get("ticketNumbers") or []:
            ticket_num = parse_ticket_number_001_to_2000(item)
            if (ticket_num in taken_nums) if ticket_num else (item in taken_combos):
                raise HTTPException(
                    status_code=409,
                    detail=f"Ticket {display_combination(item)} was claimed by another paid order.",
                )

        final_ref = str(
            body.get("trans_id")
            or body.get("payment_order_id")
            or body.get("telebirrRef")
            or f"TB-{random.randint(100000000, 999999999)}"
        ).strip()

        order["telebirrRef"] = final_ref
        order["paymentStatus"] = "PAID"
        order["status"] = "PAID"
        order["paidAt"] = datetime.now().strftime("%b %d, %Y · %H:%M")

        lottery["ticketsSold"] = min(cap, sold + qty)

        sms_receipt = existing_sms or _dispatch_ethio_sms_receipt(order)
        if not existing_sms:
            db.setdefault("sms_receipts", []).insert(0, sms_receipt)

        store.save_all(db)

        return {
            "ok": True,
            "idempotent": False,
            "alreadyPaid": False,
            "order": order,
            "smsReceipt": sms_receipt,
            "ticketsSold": lottery["ticketsSold"],
        }


@app.post("/api/contact")
def submit_contact(payload: ContactCreatePayload):
    if "@" not in payload.email or "." not in payload.email:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    db = store.get_all()
    msg_id = f"MSG-{int(time.time() * 1000)}"
    record = {
        "id": msg_id,
        "fullName": payload.fullName.strip(),
        "phone": payload.phone.strip(),
        "email": payload.email.strip(),
        "message": payload.message.strip(),
        "status": "new",
        "createdAt": datetime.now().strftime("%b %d, %Y · %H:%M"),
    }
    db["inquiries"].insert(0, record)
    store.save_all(db)
    return JSONResponse(status_code=201, content=record)


@app.post("/api/lotteries")
def create_lottery(request: Request, payload: LotteryCreatePayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    return _create_lottery_record(db, staff, payload)


@app.post("/api/lotteries/with-image")
async def create_lottery_with_image(request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    form = await request.form()
    image_upload = form.get("image")
    if not isinstance(image_upload, UploadFile) or not image_upload.filename:
        raise HTTPException(status_code=400, detail="Choose a vehicle image to upload.")

    form_data = {key: value for key, value in form.items() if key != "image"}
    try:
        payload = LotteryCreatePayload.model_validate(form_data)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    payload.image = await _store_car_image(image_upload)
    return _create_lottery_record(db, staff, payload)


@app.post("/api/lotteries/{lottery_id}/image")
async def update_lottery_image(lottery_id: str, request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    lottery = next((item for item in db["lotteries"] if item.get("id") == lottery_id), None)
    if not lottery:
        raise HTTPException(status_code=404, detail="Lottery not found.")
    if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
        raise HTTPException(status_code=403, detail="Forbidden for this vehicle.")

    form = await request.form()
    image_upload = form.get("image")
    if not isinstance(image_upload, UploadFile) or not image_upload.filename:
        raise HTTPException(status_code=400, detail="Choose a vehicle image to upload.")

    lottery["image"] = await _store_car_image(image_upload)
    store.save_all(db)
    return {"ok": True, "image": lottery["image"]}


def _create_lottery_record(
    db: dict[str, Any],
    staff: dict[str, Any],
    payload: LotteryCreatePayload,
) -> JSONResponse:
    parsed_market_value = _parse_market_value_input(payload.marketValueEtb)
    if parsed_market_value <= 0:
        raise HTTPException(
            status_code=400,
            detail="Enter a valid estimated market value (e.g. 3,500,000 ETB · Code 2).",
        )

    market_value_display = (
        payload.marketValueDisplay.strip()
        or (str(payload.marketValueEtb).strip() if isinstance(payload.marketValueEtb, str) else "")
    )
    slug_base = re.sub(r"[^a-z0-9]+", "-", payload.name.strip().lower()).strip("-") or "vehicle"
    slug = f"{slug_base}-{str(int(time.time() * 1000))[-4:]}"
    operator_email = (
        (payload.operatorEmail or staff["email"]).strip().lower()
        if staff["is_admin"]
        else staff["email"]
    )

    new_item: dict[str, Any] = {
        "id": slug,
        "name": payload.name.strip(),
        "trim": payload.trim.strip(),
        "category": payload.category.strip(),
        "image": (payload.image or "").strip() or "/static/images/car_hyundai_tucson_2024_1795673880237.jpg",
        "marketValueEtb": parsed_market_value,
        "ticketPriceEtb": payload.ticketPriceEtb,
        "serviceFeeEtb": (
            max(0, int(payload.serviceFeeEtb))
            if staff["is_admin"]
            else SERVICE_FEE_PER_TICKET_ETB
        ),
        "permitNumber": payload.permitNumber.strip()[:120] if staff["is_admin"] else "",
        "inspectionLocation": payload.inspectionLocation.strip()[:200] if staff["is_admin"] else "",
        "terms": DEFAULT_LOTTERY_TERMS,
        "requireFullSoldBeforeDraw": bool(payload.requireFullSoldBeforeDraw),
        "totalTickets": payload.totalTickets,
        "ticketsSold": 0,
        "drawDateIso": f"{payload.drawDateLocal}:00+03:00",
        "drawDateDisplay": format_eat_draw_display(payload.drawDateLocal),
        "specs": payload.specs.strip(),
        "location": payload.location.strip() if staff["is_admin"] else "",
        "operatorEmail": operator_email,
        "status": "active",
    }
    if payload.carModelYear.strip():
        new_item["carModelYear"] = payload.carModelYear.strip()
    new_item["startingTicketNumber"] = "0001"
    if market_value_display:
        new_item["marketValueDisplay"] = market_value_display
    db["lotteries"].insert(0, new_item)
    cloned_from = payload.clonedFromLotteryId.strip()
    append_operator_audit_log(
        db,
        action="LOTTERY_CLONED" if cloned_from else "LOTTERY_CREATED",
        actor_email=staff["email"],
        actor_role="admin" if staff["is_admin"] else "operator",
        lottery_id=new_item["id"],
        summary=(
            f"Cloned {new_item['name']} ({new_item['id']}) from {cloned_from} with {new_item['serviceFeeEtb']} ETB service fee."
            if cloned_from
            else f"Created lottery {new_item['name']} ({new_item['id']}) · Fee {new_item['serviceFeeEtb']} ETB."
        ),
    )
    store.save_all(db)
    return JSONResponse(status_code=201, content=new_item)


@app.put("/api/lotteries/{lottery_id}")
def update_lottery(lottery_id: str, request: Request, payload: LotteryUpdatePayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    lottery = next((l for l in db["lotteries"] if l["id"] == lottery_id), None)
    if not lottery:
        raise HTTPException(status_code=404, detail="Lottery not found.")

    if not staff["is_admin"]:
        if lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
            raise HTTPException(status_code=403, detail="Forbidden for this vehicle.")

    sold = int(lottery.get("ticketsSold", 0))
    minimum_total = min(max(1, sold), MAX_PARTICIPANTS_PER_LOTTERY)
    if payload.totalTickets < minimum_total:
        raise HTTPException(
            status_code=400,
            detail=f"Total ticket limit cannot be lower than {minimum_total:,} for this lottery.",
        )

    if "@" not in payload.operatorEmail:
        raise HTTPException(status_code=400, detail="Invalid operator email.")

    lottery["name"] = payload.name.strip()
    lottery["drawDateIso"] = f"{payload.drawDateLocal}:00+03:00"
    lottery["drawDateDisplay"] = format_eat_draw_display(payload.drawDateLocal)
    lottery["operatorEmail"] = (
        payload.operatorEmail.strip().lower() if staff["is_admin"] else lottery["operatorEmail"]
    )
    lottery["ticketPriceEtb"] = payload.ticketPriceEtb
    if staff["is_admin"] and payload.serviceFeeEtb is not None:
        lottery["serviceFeeEtb"] = max(0, int(payload.serviceFeeEtb))
    if payload.permitNumber is not None:
        lottery["permitNumber"] = payload.permitNumber.strip()[:120]
    if payload.inspectionLocation is not None:
        lottery["inspectionLocation"] = payload.inspectionLocation.strip()[:200]
    if payload.requireFullSoldBeforeDraw is not None:
        lottery["requireFullSoldBeforeDraw"] = bool(payload.requireFullSoldBeforeDraw)
    lottery["totalTickets"] = payload.totalTickets
    lottery["status"] = payload.status

    append_operator_audit_log(
        db,
        action="LOTTERY_UPDATED",
        actor_email=staff["email"],
        actor_role="admin" if staff["is_admin"] else "operator",
        lottery_id=lottery["id"],
        summary=(
            f"Updated {lottery['name']} ({lottery['id']}) · Price {lottery['ticketPriceEtb']} ETB · "
            f"Fee {get_lottery_service_fee_etb(lottery)} ETB."
        ),
    )
    store.save_all(db)
    return lottery


@app.patch("/api/lotteries/{lottery_id}/rules")
def update_lottery_draw_rules(lottery_id: str, request: Request, payload: LotteryRulesPayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    lottery = next((l for l in db["lotteries"] if l["id"] == lottery_id), None)
    if not lottery:
        raise HTTPException(status_code=404, detail="Lottery not found.")

    if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
        raise HTTPException(status_code=403, detail="Forbidden for this lottery.")

    lottery["requireFullSoldBeforeDraw"] = bool(payload.requireFullSoldBeforeDraw)
    append_operator_audit_log(
        db,
        action="DRAW_LOCK_TOGGLED",
        actor_email=staff["email"],
        actor_role="admin" if staff["is_admin"] else "operator",
        lottery_id=lottery["id"],
        summary=(
            f"{'Enabled' if lottery['requireFullSoldBeforeDraw'] else 'Disabled'} "
            f"full-sold draw lock on {lottery['name']} ({lottery['id']})."
        ),
    )
    store.save_all(db)
    return {"ok": True, "lottery": lottery}


@app.post("/api/lotteries/{lottery_id}/toggle")
def toggle_lottery_status(lottery_id: str, request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    lottery = next((l for l in db["lotteries"] if l["id"] == lottery_id), None)
    if not lottery:
        raise HTTPException(status_code=404, detail="Lottery not found.")

    if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
        raise HTTPException(status_code=403, detail="Forbidden.")

    if lottery.get("status") == "drawn":
        raise HTTPException(status_code=400, detail="Drawn lotteries cannot be toggled.")

    lottery["status"] = "active" if lottery.get("status") == "paused" else "paused"
    store.save_all(db)
    return {"id": lottery_id, "status": lottery["status"]}


@app.delete("/api/lotteries/{lottery_id}")
def delete_lottery(lottery_id: str, request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")

    before = len(db["lotteries"])
    db["lotteries"] = [l for l in db["lotteries"] if l["id"] != lottery_id]
    if len(db["lotteries"]) == before:
        raise HTTPException(status_code=404, detail="Lottery not found.")
    store.save_all(db)
    return {"deleted": lottery_id}


@app.get("/api/prizes")
def list_prizes():
    db = store.get_all()
    return {"prizes": _sanitize_prizes(db.get("prizes", []))}


@app.patch("/api/prizes/{prize_id}")
def update_prize_claim_status(
    prize_id: str,
    request: Request,
    payload: PrizeClaimStatusPayload,
):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")

    prize = next((p for p in db.get("prizes", []) if p.get("prizeId") == prize_id), None)
    if not prize:
        raise HTTPException(status_code=404, detail="Prize record not found.")

    if not staff["is_admin"]:
        lottery = next((l for l in db["lotteries"] if l["id"] == prize.get("lotteryId")), None)
        if not lottery or lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
            raise HTTPException(status_code=403, detail="Forbidden for this prize.")

    prize["claimStatus"] = payload.claimStatus
    append_operator_audit_log(
        db,
        action="PRIZE_STATUS_UPDATED",
        actor_email=staff["email"],
        actor_role="admin" if staff["is_admin"] else "operator",
        lottery_id=prize.get("lotteryId"),
        draw_id=prize.get("drawId"),
        summary=f"Updated prize {prize.get('prizeId')} ({prize.get('vehicle')}) claim status to {payload.claimStatus}.",
    )
    store.save_all(db)
    return {"prize": _sanitize_prize(prize)}


@app.get("/api/results")
def list_draw_results(lotteryId: str | None = None, outcomeStatus: str | None = None):
    db = store.get_all()
    results = db.get("draw_results", [])
    if lotteryId:
        results = [r for r in results if r.get("lotteryId") == lotteryId]
    if outcomeStatus:
        results = [r for r in results if r.get("outcomeStatus") == outcomeStatus]
    return {"results": results}


@app.post("/api/draws")
def execute_draw(request: Request, payload: DrawExecutePayload):
    with ORDER_TX_LOCK:
        db = store.get_all()
        expired_cleaned = cleanup_expired_pending_orders(db)
        staff = _current_staff_user(request, db)
        if not staff:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=401, detail="Unauthorized.")

        lottery = next((l for l in db["lotteries"] if l["id"] == payload.lotteryId), None)
        if not lottery:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=404, detail="Lottery not found.")
        if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=403, detail="Forbidden.")

        if lottery.get("status") == "drawn":
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=409, detail="Draw already completed for this lottery.")

        draw_lock = db.get("draw_locks", {}).get(lottery["id"])
        if not draw_lock or draw_lock.get("lockId") != payload.lockId or draw_lock.get("status") != "locked":
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=409, detail="Lock the confirmed ticket pool before spinning.")
        locked_entries = draw_lock.get("entries", [])
        if not locked_entries:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(
                status_code=400,
                detail="The locked ticket pool is empty.",
            )

        used_ticket_ids = set(draw_lock.get("usedTicketIds", []))
        available_entries = [
            item for item in locked_entries
            if str(item.get("ticketId") or "") not in used_ticket_ids
        ]
        if not available_entries:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=409, detail="No unused tickets remain in the locked pool.")

        clean_observer = payload.observer.strip() or "Addis Notary & Audit LLP"
        clean_city = payload.winnerCity.strip() or "Addis Ababa"
        try:
            draw = draw_digit_by_digit_winners(available_entries)
        except ValueError as exc:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except RuntimeError as exc:
            if expired_cleaned:
                store.save_all(db)
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        outcome = record_digit_by_digit_draw(
            db,
            lottery,
            draw,
            locked_count=len(locked_entries),
            actor_email=staff["email"],
            observer_name=clean_observer,
            winner_city=clean_city,
        )
        draw_lock.setdefault("usedTicketIds", []).extend(
            str(winner["winningTicketId"]) for winner in outcome["prizeWinners"]
        )
        draw_lock["status"] = "completed"
        draw_lock["result"] = outcome
        latest_draw = outcome["latestDraw"]
        append_operator_audit_log(
            db,
            action="OFFICIAL_DRAW_EXECUTED",
            actor_email=staff["email"],
            actor_role="admin" if staff["is_admin"] else "operator",
            lottery_id=lottery["id"],
            draw_id=latest_draw["drawId"],
            summary=(
                f"Executed digit-by-digit three-prize draw {latest_draw['drawId']} for {lottery['name']}. "
                f"Locked pool: {len(locked_entries):,}; attempts: {len(outcome['drawAttempts']):,}; "
                f"winners: {', '.join(winner['ticketNumber'] for winner in outcome['prizeWinners'])}."
            ),
            details=f"drawTimestamp={latest_draw['drawTimestamp']}; lockedParticipantCount={len(locked_entries)}",
        )
        store.save_all(db)

        return {
            **outcome,
            "lockedAt": draw_lock["lockedAt"],
            "winnerCity": clean_city,
            "observer": clean_observer,
            "prizeRecord": _sanitize_prize(outcome["prizeRecord"]),
            "prizeRecords": _sanitize_prizes(outcome["prizeRecords"]),
        }


@app.post("/api/draws/backup")
def draw_backup_winner(request: Request, payload: DrawBackupPayload):
    with ORDER_TX_LOCK:
        db = store.get_all()
        staff = _current_staff_user(request, db)
        if not staff:
            raise HTTPException(status_code=401, detail="Unauthorized.")
        lottery = next((l for l in db["lotteries"] if l["id"] == payload.lotteryId), None)
        if not lottery:
            raise HTTPException(status_code=404, detail="Lottery not found.")
        if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
            raise HTTPException(status_code=403, detail="Forbidden.")
        draw_lock = db.get("draw_locks", {}).get(lottery["id"])
        if not draw_lock or draw_lock.get("lockId") != payload.lockId or draw_lock.get("status") != "completed":
            raise HTTPException(status_code=409, detail="Complete the official draw before selecting a backup winner.")
        used_ticket_ids = set(draw_lock.get("usedTicketIds", []))
        available_entries = [
            item for item in draw_lock.get("entries", [])
            if str(item.get("ticketId") or "") not in used_ticket_ids
        ]
        if not available_entries:
            raise HTTPException(status_code=409, detail="No unused tickets remain in the locked pool.")
        selected = available_entries[secrets.randbelow(len(available_entries))]
        latest = db.get("latest_draw") or {}
        outcome = record_one_spin_winner(
            db,
            lottery,
            selected,
            locked_count=len(draw_lock.get("entries", [])),
            actor_email=staff["email"],
            observer_name=str(latest.get("observer") or "Addis Notary & Audit LLP"),
            winner_city=str(selected.get("location") or latest.get("winnerCity") or "Location pending confirmation"),
            backup=True,
        )
        draw_lock.setdefault("usedTicketIds", []).append(str(selected["ticketId"]))
        draw_lock["backupResults"] = [outcome] + draw_lock.get("backupResults", [])
        append_operator_audit_log(
            db,
            action="BACKUP_WINNER_SELECTED",
            actor_email=staff["email"],
            actor_role="admin" if staff["is_admin"] else "operator",
            lottery_id=lottery["id"],
            draw_id=outcome["drawId"],
            summary=f"Selected backup winner {outcome['winningTicketId']} for {lottery['name']}.",
            details=f"lockedParticipantCount={len(draw_lock.get('entries', []))}",
        )
        store.save_all(db)
        return {
            **outcome,
            "lockedAt": draw_lock["lockedAt"],
            "winnerRecord": outcome["winnerRecord"],
            "auditRecord": outcome["auditRecord"],
            "prizeRecord": _sanitize_prize(outcome["prizeRecord"]),
        }


@app.post("/api/draws/winner-sms")
def send_draw_winner_sms(request: Request, payload: DrawWinnerSmsPayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff:
        raise HTTPException(status_code=401, detail="Unauthorized.")
    lottery = next((l for l in db["lotteries"] if l["id"] == payload.lotteryId), None)
    if not lottery:
        raise HTTPException(status_code=404, detail="Lottery not found.")
    if not staff["is_admin"] and lottery.get("operatorEmail", "").strip().lower() != staff["email"]:
        raise HTTPException(status_code=403, detail="Forbidden.")
    draw_lock = db.get("draw_locks", {}).get(lottery["id"])
    if not draw_lock or draw_lock.get("lockId") != payload.lockId:
        raise HTTPException(status_code=404, detail="Draw record not found.")
    all_results = [draw_lock.get("result"), *draw_lock.get("backupResults", [])]
    winner = None
    for result in all_results:
        if not result:
            continue
        prize_winners = result.get("prizeWinners", [])
        matched_prize = next(
            (
                item
                for item in prize_winners
                if item.get("winningTicketId") == payload.ticketId
            ),
            None,
        )
        if matched_prize:
            locked_entry = next(
                (
                    item
                    for item in draw_lock.get("entries", [])
                    if str(item.get("ticketId") or "") == payload.ticketId
                ),
                {},
            )
            winner = {
                **matched_prize,
                "drawId": result.get("drawId"),
                "phoneNumber": locked_entry.get("phoneNumber", ""),
            }
            break
        if result.get("winningTicketId") == payload.ticketId:
            winner = result
            break
    if not winner:
        raise HTTPException(status_code=404, detail="Winner ticket not found in this locked draw.")
    sms_body = (
        f"Congratulations {winner.get('participantName') or 'Winner'}! "
        f"Ticket {winner.get('winningTicketId')} won the {lottery['name']}. "
        "Our team will contact you shortly."
    )
    delivery = _send_admin_notification_sms(str(winner.get("phoneNumber") or ""), sms_body)
    if delivery["status"] != "SENT":
        raise HTTPException(status_code=503, detail=delivery["error"] or "Unable to send winner SMS.")
    audit_db = store.get_all()
    append_operator_audit_log(
        audit_db,
        action="WINNER_SMS_SENT",
        actor_email=staff["email"],
        actor_role="admin" if staff["is_admin"] else "operator",
        lottery_id=lottery["id"],
        draw_id=str(winner.get("drawId") or ""),
        summary=f"Sent winner notification SMS for ticket {payload.ticketId}.",
        details=f"provider={delivery['provider']}",
    )
    store.save_all(audit_db)
    return {"sent": True, "provider": delivery["provider"]}


@app.patch("/api/inquiries/{inquiry_id}")
def update_inquiry_status(inquiry_id: str, request: Request, payload: InquiryStatusPayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")

    inq = next((i for i in db["inquiries"] if i["id"] == inquiry_id), None)
    if not inq:
        raise HTTPException(status_code=404, detail="Inquiry not found.")
    inq["status"] = payload.status
    store.save_all(db)
    return inq


@app.post("/api/operators")
def add_operator(request: Request, payload: StaffGrantPayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")
    record = {
        "uid": payload.uid.strip(),
        "email": payload.email.strip().lower(),
        "name": payload.label.strip(),
        "grantedBy": staff["email"],
    }
    db["operators"] = [o for o in db["operators"] if o["uid"] != record["uid"]]
    db["operators"].insert(0, record)
    store.save_all(db)
    return record


@app.delete("/api/operators/{uid}")
def remove_operator(uid: str, request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")
    db["operators"] = [o for o in db["operators"] if o["uid"] != uid]
    store.save_all(db)
    return {"deleted": uid}


@app.post("/api/admins")
def add_admin(request: Request, payload: StaffGrantPayload):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")
    record = {
        "uid": payload.uid.strip(),
        "email": payload.email.strip().lower(),
        "label": payload.label.strip(),
        "grantedBy": staff["email"],
    }
    db["admins"] = [a for a in db["admins"] if a["uid"] != record["uid"]]
    db["admins"].insert(0, record)
    store.save_all(db)
    return record


@app.delete("/api/admins/{uid}")
def remove_admin(uid: str, request: Request):
    db = store.get_all()
    staff = _current_staff_user(request, db)
    if not staff or not staff["is_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required.")
    db["admins"] = [a for a in db["admins"] if a["uid"] != uid]
    store.save_all(db)
    return {"deleted": uid}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=os.getenv("APP_HOST", "0.0.0.0"),
        port=int(os.getenv("APP_PORT", "8001")),
        reload=True,
    )
