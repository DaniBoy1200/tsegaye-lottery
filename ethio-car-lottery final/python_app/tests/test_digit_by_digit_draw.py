import unittest
from unittest.mock import patch

from main import _build_live_draw_showcase
from app.lottery_engine import (
    draw_digit_by_digit_winners,
    generate_three_round_draw,
    generate_ticket_number_digits,
    select_registered_ticket,
)
from app.store import build_members_by_lottery, build_verified_participants, get_lottery_registered_tickets
from app.winner_engine import record_digit_by_digit_draw, record_verified_winner


class DigitByDigitDrawTests(unittest.TestCase):
    def test_random_draw_is_uniformly_bounded_to_ticket_range(self):
        with patch("app.lottery_engine.secrets.randbelow", side_effect=[0, 1999]) as randbelow:
            self.assertEqual(generate_ticket_number_digits(), (0, 0, 0, 1))
            self.assertEqual(generate_ticket_number_digits(), (2, 0, 0, 0))
        self.assertEqual(
            [call.args[0] for call in randbelow.call_args_list],
            [2000, 2000],
        )

    def test_unsold_and_repeat_rolls_are_logged_before_three_distinct_winners(self):
        entries = [
            {
                "ticketId": "ticket-42",
                "ticketNumber": "0042",
                "participantName": "Member 42",
                "maskedPhone": "+251 911 *** 042",
                "country": "Ethiopia",
                "location": "Bole, Addis Ababa",
            },
            {
                "ticketId": "ticket-7",
                "ticketNumber": "0007",
                "participantName": "Member 7",
                "maskedPhone": "+251 911 *** 007",
                "country": "UAE",
                "location": "Dubai",
            },
            {
                "ticketId": "ticket-1999",
                "ticketNumber": "1999",
                "participantName": "Member 1999",
                "maskedPhone": "+251 911 *** 999",
                "country": "Canada",
                "location": "Toronto",
            },
        ]
        random_values = [
            0,  # 0001: not sold
            41,  # 0042: first-place winner
            41,  # 0042: already won, redraw
            6,  # 0007: second-place winner
            1999,  # 2000: not sold, but in range
            1998,  # 1999: third-place winner
        ]
        with patch("app.lottery_engine.secrets.randbelow", side_effect=random_values):
            draw = draw_digit_by_digit_winners(entries)

        self.assertEqual(
            [winner["ticketNumber"] for winner in draw["winners"]],
            ["0042", "0007", "1999"],
        )
        self.assertEqual(
            [attempt["ticketNumber"] for attempt in draw["attempts"]],
            ["0001", "0042", "0042", "0007", "2000", "1999"],
        )
        self.assertTrue(all(1 <= int(attempt["ticketNumber"]) <= 2000 for attempt in draw["attempts"]))
        self.assertEqual(
            [attempt["outcomeStatus"] for attempt in draw["attempts"]],
            [
                "UNREGISTERED_REDRAW",
                "REGISTERED_MATCH",
                "UNREGISTERED_REDRAW",
                "REGISTERED_MATCH",
                "UNREGISTERED_REDRAW",
                "REGISTERED_MATCH",
            ],
        )
        self.assertEqual(draw["attempts"][2]["redrawReason"], "already_won")
        self.assertEqual([winner["valueEtb"] for winner in draw["winners"]], [None, 100000, 50000])

        db = {"winners": [], "prizes": [], "audit_logs": [], "draw_results": []}
        lottery = {"id": "test-draw", "name": "Test Vehicle", "marketValueEtb": 25000000}
        result = record_digit_by_digit_draw(
            db,
            lottery,
            draw,
            locked_count=3,
            actor_email="operator@example.test",
            observer_name="Auditor",
            winner_city="Addis Ababa",
        )
        self.assertEqual(len(result["prizeWinners"]), 3)
        self.assertEqual(len(db["draw_results"]), 6)
        self.assertEqual(db["winners"][0]["country"], "Ethiopia")
        self.assertEqual(db["winners"][0]["location"], "Bole, Addis Ababa")
        self.assertEqual(db["winners"][1]["prizeValueEtb"], 100000)
        self.assertEqual(db["winners"][2]["prizeValueEtb"], 50000)
        self.assertEqual(lottery["status"], "drawn")

    def test_draw_requires_three_distinct_confirmed_ticket_numbers(self):
        with self.assertRaisesRegex(ValueError, "At least three distinct confirmed tickets"):
            draw_digit_by_digit_winners(
                [
                    {"ticketId": "only-one", "ticketNumber": "0001"},
                    {"ticketId": "invalid", "ticketNumber": "2001"},
                ]
            )

    def test_retired_draw_paths_cannot_select_a_winner_without_a_roll(self):
        with self.assertRaisesRegex(RuntimeError, "confirmed-ticket digit draw"):
            generate_three_round_draw({}, "test-draw")
        with self.assertRaisesRegex(RuntimeError, "draw and match a ticket number"):
            select_registered_ticket({}, "test-draw")
        with self.assertRaisesRegex(ValueError, "does not match an eligible"):
            record_verified_winner(
                {"orders": [], "participants": []},
                {"id": "test-draw", "name": "Test Vehicle"},
                {
                    "round1Sequence": [0, 0, 0, 1],
                    "round2Sequence": [0, 0, 0, 2],
                    "round3Sequence": [1, 2, 3, 4],
                    "matchedEntry": {
                        "ticketId": "not-confirmed",
                        "participantName": "Not Confirmed",
                        "combination": "1-2-3-4",
                    },
                },
            )

    def test_legacy_showcase_sequence_is_rebuilt_from_a_confirmed_valid_ticket(self):
        db = {
            "latest_draw": {
                "drawType": "ONE_SPIN",
                "lotteryId": "test-draw",
                "winningCombination": "#1221",
                "winningTicketId": "ticket-1221",
                "participantName": "Test Member",
                "round3Sequence": [6, 9, 5, 8],
            },
            "orders": [
                {
                    "id": "order-1",
                    "lotteryId": "test-draw",
                    "status": "PAID",
                    "participantName": "Test Member",
                    "phoneNumber": "+251911204800",
                    "ticketNumbers": ["1221"],
                    "ticketIds": ["ticket-1221"],
                }
            ],
            "participants": [],
        }

        showcase = _build_live_draw_showcase(db)

        self.assertTrue(showcase["officialDrawAvailable"])
        self.assertEqual(showcase["round3Sequence"], [1, 2, 2, 1])
        self.assertEqual(showcase["winningCombination"], "1221")
        self.assertEqual(db["latest_draw"]["round3Sequence"], [6, 9, 5, 8])

        db["orders"] = []
        self.assertFalse(_build_live_draw_showcase(db)["officialDrawAvailable"])

    def test_live_showcase_accepts_four_digit_ticket_numbers(self):
        for ticket_number, expected_sequence in (
            ("0001", [0, 0, 0, 1]),
            ("2000", [2, 0, 0, 0]),
        ):
            with self.subTest(ticket_number=ticket_number):
                db = {
                    "latest_draw": {
                        "drawType": "ONE_SPIN",
                        "lotteryId": "test-draw",
                        "winningCombination": f"#{ticket_number}",
                        "winningTicketId": f"ticket-{ticket_number}",
                    },
                    "orders": [
                        {
                            "id": "order-1",
                            "lotteryId": "test-draw",
                            "status": "PAID",
                            "participantName": "Test Member",
                            "phoneNumber": "+251911204800",
                            "ticketNumbers": [ticket_number],
                            "ticketIds": [f"ticket-{ticket_number}"],
                        }
                    ],
                    "participants": [],
                }

                showcase = _build_live_draw_showcase(db)

                self.assertTrue(showcase["officialDrawAvailable"])
                self.assertEqual(showcase["round3Sequence"], expected_sequence)
                self.assertEqual(showcase["winningCombination"], ticket_number)

    def test_sold_ticket_records_include_number_and_country(self):
        db = {
            "orders": [
                {
                    "id": "order-1",
                    "lotteryId": "lottery-1",
                    "status": "PAID",
                    "participantName": "Test Member",
                    "phoneNumber": "+251911204800",
                    "ticketNumbers": ["42"],
                    "ticketIds": ["ticket-42"],
                    "country": "",
                    "location": "",
                }
            ],
            "participants": [
                {
                    "phoneNumber": "+251911204800",
                    "country": "Ethiopia",
                    "location": "Bole, Addis Ababa",
                }
            ],
            "lotteries": [{"id": "lottery-1", "name": "Test Draw", "status": "active"}],
        }

        entries = get_lottery_registered_tickets(db, "lottery-1")

        self.assertEqual(entries[0]["ticketNumber"], "0042")
        self.assertEqual(entries[0]["country"], "Ethiopia")
        self.assertEqual(entries[0]["location"], "Bole, Addis Ababa")
        self.assertEqual(build_verified_participants(db)[0]["location"], "Bole, Addis Ababa")
        member = build_members_by_lottery(db, {"lottery-1"})[0]["members"][0]
        self.assertEqual(member["country"], "Ethiopia")
        self.assertEqual(member["location"], "Bole, Addis Ababa")


if __name__ == "__main__":
    unittest.main()
