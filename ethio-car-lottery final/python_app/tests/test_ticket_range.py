import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.store import (
    DEFAULT_LOTTERY_TERMS,
    MAX_PARTICIPANTS_PER_LOTTERY,
    TICKET_GRID_MAX,
    DataStore,
    compute_grid_sold_ticket_numbers,
    default_seed_data,
    format_ticket_number3,
    parse_ticket_number_001_to_2000,
)


class TicketRangeTests(unittest.TestCase):
    def test_ticket_numbers_are_four_digits_and_bounded(self):
        self.assertEqual(MAX_PARTICIPANTS_PER_LOTTERY, 2000)
        self.assertEqual(TICKET_GRID_MAX, 2000)
        self.assertEqual(format_ticket_number3(1), "0001")
        self.assertEqual(format_ticket_number3(2000), "2000")
        self.assertEqual(parse_ticket_number_001_to_2000("1"), "0001")
        self.assertEqual(parse_ticket_number_001_to_2000("2000"), "2000")
        self.assertIsNone(parse_ticket_number_001_to_2000("0"))
        self.assertIsNone(parse_ticket_number_001_to_2000("2001"))
        self.assertIsNone(parse_ticket_number_001_to_2000("1-2-3-4"))

    def test_seed_and_loaded_lottery_cap_at_two_thousand(self):
        seed = default_seed_data()
        self.assertTrue(
            all(lottery["totalTickets"] == 2000 for lottery in seed["lotteries"])
        )

        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / "db.json"
            db_path.write_text(
                json.dumps(
                    {
                        "lotteries": [
                            {
                                "id": "legacy-lottery",
                                "totalTickets": 2400,
                                "startingTicketNumber": "001",
                                "operatorEmail": "operator@example.com",
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )
            loaded = DataStore(db_path).get_all()

        self.assertEqual(loaded["lotteries"][0]["totalTickets"], 2000)
        self.assertEqual(loaded["lotteries"][0]["startingTicketNumber"], "0001")
        self.assertEqual(loaded["lotteries"][0]["terms"], DEFAULT_LOTTERY_TERMS)
        self.assertEqual(loaded["lotteries"][0]["status"], "active")
        self.assertEqual(loaded["lotteries"][0]["permitNumber"], "")
        self.assertEqual(loaded["lotteries"][0]["inspectionLocation"], "")
        self.assertEqual(loaded["lotteries"][0]["location"], "")

    def test_store_repairs_missing_and_malformed_collections(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / "db.json"
            db_path.write_text(
                json.dumps(
                    {
                        "lotteries": [None],
                        "orders": [None],
                        "participants": [None],
                    }
                ),
                encoding="utf-8",
            )
            loaded = DataStore(db_path).get_all()

        self.assertEqual(loaded["lotteries"], [])
        self.assertEqual(loaded["orders"], [])
        self.assertEqual(loaded["participants"], [])
        self.assertIsInstance(loaded["winners"], list)
        self.assertIsInstance(loaded["audit_logs"], list)
        self.assertIsInstance(loaded["draw_locks"], dict)

    def test_full_grid_marks_every_number_sold(self):
        sold = compute_grid_sold_ticket_numbers(
            {"orders": []},
            {"id": "full-lottery", "totalTickets": 2400, "ticketsSold": 2000},
        )
        self.assertEqual(len(sold), 2000)
        self.assertIn("0001", sold)
        self.assertIn("2000", sold)

    def test_operator_can_create_round_without_metadata_or_terms_inputs(self):
        import main

        with tempfile.TemporaryDirectory() as temp_dir:
            temp_store = DataStore(Path(temp_dir) / "db.json")
            db = temp_store.get_all()
            payload = main.LotteryCreatePayload(
                name="Example Vehicle",
                trim="Standard Edition",
                category="SUV",
                marketValueEtb=1000000,
                ticketPriceEtb=100,
                totalTickets=2000,
                drawDateLocal="2027-01-20T18:00",
            )

            with patch.object(main, "store", temp_store):
                response = main._create_lottery_record(
                    db,
                    {"email": "operator@example.com", "is_admin": False},
                    payload,
                )

        created = json.loads(response.body.decode("utf-8"))
        self.assertEqual(created["terms"], DEFAULT_LOTTERY_TERMS)
        self.assertEqual(created["permitNumber"], "")
        self.assertEqual(created["inspectionLocation"], "")
        self.assertEqual(created["location"], "")
        self.assertEqual(created["specs"], "")
        self.assertEqual(created["status"], "active")
        self.assertTrue(main._is_customer_visible_lottery(created))

    def test_order_payloads_accept_more_than_ten_tickets(self):
        import main

        payload = main.OrderCreatePayload(
            lotteryId="lottery-1",
            participantName="Example User",
            phoneNumber="+251911234567",
            ticketNumbers=[format_ticket_number3(i) for i in range(1, 12)],
        )

        self.assertEqual(len(payload.ticketNumbers), 11)

        offline_payload = main.OfflineCashBookingPayload(
            lotteryId="lottery-1",
            participantName="Example User",
            phoneNumber="+251911234567",
            ticketNumbers=[format_ticket_number3(i) for i in range(1, 12)],
        )

        self.assertEqual(len(offline_payload.ticketNumbers), 11)


if __name__ == "__main__":
    unittest.main()
