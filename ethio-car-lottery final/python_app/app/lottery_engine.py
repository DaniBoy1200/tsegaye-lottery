from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any

from app.store import (
    MAX_PICK_DIGIT,
    MIN_PICK_DIGIT,
    TICKET_GRID_MAX,
    format_combination,
    get_lottery_registered_tickets,
    normalize_phone_key,
    parse_ticket_number_001_to_2000,
)

DRAW_PRIZE_TIERS: tuple[dict[str, Any], ...] = (
    {
        "place": 1,
        "rank": "1st Place",
        "rankAm": "1ኛ ደረጃ",
        "title": "Main Car Prize",
        "titleAm": "ዋናው የመኪና ሽልማት",
        "valueEtb": None,
    },
    {
        "place": 2,
        "rank": "2nd Place",
        "rankAm": "2ኛ ደረጃ",
        "title": "100,000 ETB",
        "titleAm": "100,000 ብር",
        "valueEtb": 100000,
    },
    {
        "place": 3,
        "rank": "3rd Place",
        "rankAm": "3ኛ ደረጃ",
        "title": "50,000 ETB",
        "titleAm": "50,000 ብር",
        "valueEtb": 50000,
    },
)
MAX_DIGIT_DRAW_ATTEMPTS = 100_000


def generate_ticket_number_digits() -> tuple[int, int, int, int]:
    """Uniformly draw one valid 0001–2000 ticket and return its display digits."""
    number = secrets.randbelow(TICKET_GRID_MAX) + 1
    return (number // 1000, number // 100 % 10, number // 10 % 10, number % 10)


def draw_digit_by_digit_winners(entries: list[dict[str, Any]]) -> dict[str, Any]:
    """Roll independently generated ticket numbers until each prize has a sold ticket."""
    sold_by_number: dict[str, dict[str, Any]] = {}
    for entry in entries:
        ticket_number = parse_ticket_number_001_to_2000(
            entry.get("ticketNumber") or entry.get("combination")
        )
        ticket_id = str(entry.get("ticketId") or "").strip()
        if ticket_number and ticket_id:
            sold_by_number.setdefault(ticket_number, entry)

    if len(sold_by_number) < len(DRAW_PRIZE_TIERS):
        raise ValueError(
            "At least three distinct confirmed tickets from 0001 to 2000 are required for all prize tiers."
        )

    attempts: list[dict[str, Any]] = []
    winners: list[dict[str, Any]] = []
    used_ticket_ids: set[str] = set()

    for tier in DRAW_PRIZE_TIERS:
        while len(attempts) < MAX_DIGIT_DRAW_ATTEMPTS:
            digits = generate_ticket_number_digits()
            ticket_number = "".join(str(digit) for digit in digits)
            entry = sold_by_number.get(ticket_number)
            is_repeat = bool(entry and str(entry.get("ticketId")) in used_ticket_ids)
            is_winner = entry is not None and not is_repeat
            attempt = {
                "attemptNumber": len(attempts) + 1,
                "place": tier["place"],
                "prizeTier": tier["rank"],
                "prizeTierAm": tier["rankAm"],
                "sequence": list(digits),
                "ticketNumber": ticket_number,
                "outcomeStatus": (
                    "REGISTERED_MATCH"
                    if is_winner
                    else "UNREGISTERED_REDRAW"
                ),
                "redrawReason": (
                    "already_won"
                    if is_repeat
                    else "not_sold"
                    if entry is None
                    else ""
                ),
                "timestampIso": datetime.now(timezone.utc).isoformat(),
            }
            if is_winner and entry is not None:
                used_ticket_ids.add(str(entry["ticketId"]))
                winner = {
                    **tier,
                    "ticketNumber": ticket_number,
                    "sequence": list(digits),
                    "entry": entry,
                    "attemptNumber": attempt["attemptNumber"],
                }
                winners.append(winner)
                attempt.update(
                    {
                        "winningTicketId": str(entry["ticketId"]),
                        "participantName": str(entry.get("participantName") or ""),
                        "maskedPhone": str(entry.get("maskedPhone") or ""),
                        "country": str(entry.get("country") or ""),
                        "location": str(entry.get("location") or ""),
                        "region": str(entry.get("region") or "Addis Ababa"),
                    }
                )
            attempts.append(attempt)
            if is_winner:
                break
        else:
            raise RuntimeError(
                "The digit draw exceeded its safety limit before all prize winners were selected."
            )

    return {"attempts": attempts, "winners": winners}


def generate_random_digits() -> tuple[int, int, int, int]:
    """Generate 4 distinct (non-repeating) random digits from 0..9."""
    pool = list(range(MIN_PICK_DIGIT, MAX_PICK_DIGIT + 1))
    for i in range(len(pool) - 1, 0, -1):
        j = secrets.randbelow(i + 1)
        pool[i], pool[j] = pool[j], pool[i]
    return (pool[0], pool[1], pool[2], pool[3])


def pick_unregistered_combination(
    taken: set[str],
    exclude: set[str] | None = None,
) -> tuple[int, int, int, int]:
    """Pick 4 distinct digits (0..9) guaranteed absent from registered entries."""
    blocked = set(taken)
    if exclude:
        blocked.update(exclude)

    for _ in range(2500):
        digits = generate_random_digits()
        key = format_combination(digits)
        if key not in blocked:
            return digits

    for d1 in range(MIN_PICK_DIGIT, MAX_PICK_DIGIT + 1):
        for d2 in range(MIN_PICK_DIGIT, MAX_PICK_DIGIT + 1):
            if d2 == d1:
                continue
            for d3 in range(MIN_PICK_DIGIT, MAX_PICK_DIGIT + 1):
                if d3 in (d1, d2):
                    continue
                for d4 in range(MIN_PICK_DIGIT, MAX_PICK_DIGIT + 1):
                    if d4 in (d1, d2, d3):
                        continue
                    key = f"{d1}-{d2}-{d3}-{d4}"
                    if key not in blocked:
                        return (d1, d2, d3, d4)

    return (0, 1, 2, 3)


def get_won_exclusion_sets(db: dict[str, Any]) -> tuple[set[str], set[str]]:
    """Return (won_ticket_ids, won_phone_keys) across all recorded prizes and winners."""
    won_ticket_ids: set[str] = set()
    won_phone_keys: set[str] = set()

    for prize in db.get("prizes", []):
        tid = str(prize.get("winningTicketId") or "").strip()
        if tid:
            won_ticket_ids.add(tid)
        pkey = normalize_phone_key(prize.get("phoneNumber"))
        if pkey:
            won_phone_keys.add(pkey)

    for winner in db.get("winners", []):
        tid = str(winner.get("winningTicketId") or "").strip()
        if tid:
            won_ticket_ids.add(tid)

    if won_ticket_ids:
        for order in db.get("orders", []):
            t_ids = [str(x) for x in (order.get("ticketIds") or [])]
            if any(tid in won_ticket_ids for tid in t_ids):
                pkey = normalize_phone_key(order.get("phoneNumber"))
                if pkey:
                    won_phone_keys.add(pkey)

    return won_ticket_ids, won_phone_keys


def get_eligible_registered_tickets(
    db: dict[str, Any],
    lottery_id: str | None = None,
) -> list[dict[str, Any]]:
    """Return registered paid tickets strictly excluding previously won tickets and players."""
    won_ticket_ids, won_phone_keys = get_won_exclusion_sets(db)
    raw_pool: list[dict[str, Any]] = []
    if lottery_id:
        raw_pool = get_lottery_registered_tickets(db, lottery_id)
    else:
        for lottery in db.get("lotteries", []):
            raw_pool.extend(get_lottery_registered_tickets(db, str(lottery.get("id", ""))))

    eligible: list[dict[str, Any]] = []
    for entry in raw_pool:
        tid = str(entry.get("ticketId") or "").strip()
        if tid and tid in won_ticket_ids:
            continue
        pkey = normalize_phone_key(entry.get("phoneNumber"))
        if pkey and pkey in won_phone_keys:
            continue
        eligible.append(entry)
    return eligible


def select_registered_ticket(
    db: dict[str, Any],
    lottery_id: str | None = None,
) -> dict[str, Any] | None:
    """Reject the retired path that selected participants without drawing numbers."""
    eligible_count = len(get_eligible_registered_tickets(db, lottery_id))
    raise RuntimeError(
        f"Direct participant selection is disabled ({eligible_count} eligible tickets found); "
        "draw and match a ticket number."
    )


def generate_three_round_draw(
    db: dict[str, Any],
    lottery_id: str,
) -> dict[str, Any]:
    """Reject the retired client-selected-winner draw path."""
    eligible_count = len(get_eligible_registered_tickets(db, lottery_id))
    raise RuntimeError(
        f"Legacy three-round selection is disabled for {lottery_id} "
        f"({eligible_count} eligible tickets found); use the confirmed-ticket digit draw."
    )

