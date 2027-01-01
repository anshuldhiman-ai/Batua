"""Unit, quota-guard, and route tests for local-first NL parsing + Gemini RAG."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from unittest.mock import patch

import pytest

import local_catalog
import nl_rag


@pytest.fixture(autouse=True)
def _clean_quota_state():
    nl_rag.reset_quota_state()
    yield
    nl_rag.reset_quota_state()


def _history():
    return [
        {
            "date": "2026-12-20",
            "description": "Chai Tapri",
            "amount": -20.0,
            "category": "Snacks",
            "payment_method": "UPI",
        },
        {
            "date": "2026-12-19",
            "description": "Chai Tapri",
            "amount": -25.0,
            "category": "Snacks",
            "payment_method": "UPI",
        },
        {
            "date": "2026-12-15",
            "description": "Swiggy Refund",
            "amount": 350.0,
            "category": "Food Delivery",
            "payment_method": "UPI",
        },
        {
            "date": "2026-12-10",
            "description": "Rent",
            "amount": -15000.0,
            "category": "Housing/Rent",
            "payment_method": "Bank Transfer",
        },
    ]


def test_retrieve_similar_transactions_dedupes_and_ranks():
    hits = nl_rag.retrieve_similar_transactions("chai 30 upi", _history(), limit=5)
    assert len(hits) == 1
    assert hits[0]["description"] == "Chai Tapri"


def test_catalog_suggests_maggi_variants_and_fixes_typos():
    items = local_catalog.suggest_items("maggie", limit=5)
    names = [item["name"] for item in items]
    assert "Nestlé Maggi Masala Noodles" in names
    assert all(item["source"] == "catalog" for item in items)

    typo_items = local_catalog.suggest_items("zometo", limit=3)
    assert typo_items[0]["name"] == "Zomato"


def test_local_catalog_resolves_before_gemini_with_zero_calls():
    draft = {
        "kind": "single",
        "description": "maggie",
        "amount": -28.0,
        "txn_type": "debit",
        "category": "Other",
        "payment_method": "UPI",
        "date": "2027-01-01",
        "quantity": 1,
        "price": 28.0,
    }
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json") as mock_chat:
        out = nl_rag.refine_with_gemini_rag("maggie 28 upi", draft, _history())
    mock_chat.assert_not_called()
    assert out["parser_source"] == "local_catalog"
    assert out["description"] == "Nestlé Maggi Masala Noodles"
    assert out["category"] == "Snacks"
    assert out["amount"] == -28.0
    assert out["txn_type"] == "debit"


def test_local_history_resolves_exact_match_before_gemini():
    draft = {
        "kind": "single",
        "description": "Chai Tapri",
        "amount": -25.0,
        "txn_type": "debit",
        "category": "Other",
        "payment_method": "",
        "date": "2027-01-01",
        "quantity": 1,
        "price": 25.0,
    }
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json") as mock_chat:
        out = nl_rag.refine_with_gemini_rag("chai tapri 25", draft, _history())
    mock_chat.assert_not_called()
    assert out["parser_source"] == "local_history"
    assert out["category"] == "Snacks"
    assert out["payment_method"] == "UPI"
    assert out["amount"] == -25.0


def test_refine_skips_when_gemini_disabled_and_no_local_hit():
    draft = {
        "kind": "single",
        "description": "Local Corner Baker",
        "amount": -90.0,
        "txn_type": "debit",
        "category": "Other",
        "payment_method": "",
        "date": "2027-01-01",
        "quantity": 1,
        "price": 90.0,
    }
    with patch("ai.is_enabled", return_value=False), \
         patch("ai.chat_json") as mock_chat:
        out = nl_rag.refine_with_gemini_rag("local corner baker 90", draft, _history())
    mock_chat.assert_not_called()
    assert out == draft


def test_refine_flips_credit_debit_and_caches_repeat_query():
    draft = {
        "kind": "single",
        "description": "Swiggy Settlement",
        "amount": -350.0,
        "txn_type": "debit",
        "category": "Other",
        "payment_method": "",
        "date": "2027-01-01",
        "quantity": 1,
        "price": 350.0,
    }
    captured = {}

    def fake_chat_json(system, prompt, **kwargs):
        captured["prompt"] = prompt
        return {
            "description": "Swiggy Order Refund",
            "amount": 350.0,
            "txn_type": "credit",
            "category": "Custom Refunds",
            "payment_method": "upi",
            "date": "2099-05-01",  # must clamp to today
            "quantity": 1,
            "price_text": "",
            "notes": "Order cancelled",
        }

    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json", side_effect=fake_chat_json) as mock_chat:
        first = nl_rag.refine_with_gemini_rag(
            "got refund from swiggy 350",
            draft,
            _history(),
            custom_categories=["Custom Refunds"],
            today=datetime(2027, 1, 1),
        )
        second = nl_rag.refine_with_gemini_rag(
            "got refund from swiggy 500",
            {**draft, "amount": -500.0},
            _history(),
            custom_categories=["Custom Refunds"],
            today=datetime(2027, 1, 1),
        )

    assert mock_chat.call_count == 1
    assert "Swiggy Refund" in captured["prompt"]
    assert "Custom Refunds" in captured["prompt"]
    assert first["txn_type"] == "credit"
    assert first["amount"] == 350.0
    assert first["category"] == "Custom Refunds"
    assert first["payment_method"] == "UPI"
    assert first["date"] == "2027-01-01"
    assert first["parser_source"] == "gemini_rag"

    # Second call with a different amount hits local cache (0 Gemini calls).
    assert second["parser_source"] == "local_cache"
    assert second["txn_type"] == "credit"
    assert second["amount"] == 500.0
    assert second["category"] == "Custom Refunds"


def test_30_tps_burst_stays_within_rpm_and_tpm_limits(monkeypatch):
    monkeypatch.setenv("NL_GEMINI_MAX_RPM", "5")
    monkeypatch.setenv("NL_GEMINI_MAX_TPM", "5000")
    monkeypatch.setenv("NL_GEMINI_MAX_IN_FLIGHT", "2")

    calls = []

    def fake_chat_json(system, prompt, **kwargs):
        calls.append(len(system) + len(prompt))
        return {
            "description": "Custom Item",
            "amount": -100.0,
            "txn_type": "debit",
            "category": "Other",
            "payment_method": "",
            "date": "2027-01-01",
            "quantity": 1,
        }

    def fire(idx: int):
        draft = {
            "kind": "single",
            "description": f"obscureshop{idx}",
            "amount": -100.0,
            "txn_type": "debit",
            "category": "Other",
            "payment_method": "",
            "date": "2027-01-01",
            "quantity": 1,
            "price": 100.0,
        }
        return nl_rag.refine_with_gemini_rag(
            f"obscureshop{idx} 100",
            draft,
            _history(),
            today=datetime(2027, 1, 1),
        )

    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json", side_effect=fake_chat_json):
        with ThreadPoolExecutor(max_workers=10) as pool:
            results = list(pool.map(fire, range(30)))

    assert len(calls) <= 5
    status = nl_rag.quota_status()
    assert status["rpm_used"] <= 5
    assert status["tpm_used"] <= 5000
    assert status["rate_limited"] >= 25
    assert all(r["parser_source"] in ("gemini_rag", "local_rate_limited") for r in results)


def test_parse_nl_suggest_and_quota_routes(client):
    res = client.get("/api/parse-nl/suggest", params={"q": "maggie", "limit": 4})
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "local_catalog"
    assert any("Maggi" in item["name"] for item in body["items"])

    qres = client.get("/api/parse-nl/quota")
    assert qres.status_code == 200
    qbody = qres.json()
    assert "rpm_limit" in qbody and "tpm_limit" in qbody and "local_catalog_hits" in qbody


def test_parse_nl_route_history_short_circuit_and_unseen_gemini_rag(client):
    client.post("/api/transactions", json={
        "date": "2026-12-20",
        "description": "Artisan Roaster",
        "amount": -220.0,
        "category": "Food & Dining",
        "payment_method": "UPI",
    })

    # Exact history match resolves locally without touching Gemini.
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json") as mock_chat:
        local_res = client.post("/api/parse-nl", json={"text": "artisan roaster 260"})
    mock_chat.assert_not_called()
    assert local_res.status_code == 200
    lbody = local_res.json()
    assert lbody["parser_source"] == "local_history"
    assert lbody["category"] == "Food & Dining"
    assert lbody["payment_method"] == "UPI"
    assert lbody["amount"] == -260.0

    # Unseen phrase calls Gemini RAG grounded on similar history.
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json", return_value={
             "description": "Roaster Cold Brew",
             "amount": -290.0,
             "txn_type": "debit",
             "category": "Beverages",
             "payment_method": "UPI",
             "date": "2027-01-01",
             "quantity": 1,
             "notes": "Iced",
         }):
        gem_res = client.post("/api/parse-nl", json={"text": "roaster brew 290"})
    assert gem_res.status_code == 200
    gbody = gem_res.json()
    assert gbody["parser_source"] == "gemini_rag"
    assert gbody["category"] == "Beverages"
    assert gbody["payment_method"] == "UPI"
    assert gbody["amount"] == -290.0


def test_transportation_merges_into_travel_everywhere(client):
    # Legacy saved transaction under "Transportation" merges on GET /api/categories/.
    client.post("/api/transactions", json={
        "date": "2026-12-18",
        "description": "City Shuttle",
        "amount": -120.0,
        "category": "Transportation",
        "payment_method": "UPI",
    })
    cats_res = client.get("/api/categories/")
    assert cats_res.status_code == 200
    cats = cats_res.json()["categories"]
    assert "Travel" in cats
    assert "Transportation" not in cats

    txns_res = client.get("/api/transactions")
    assert txns_res.status_code == 200
    items = txns_res.json().get("transactions") or txns_res.json().get("items") or []
    shuttle = next((t for t in items if t["description"] == "City Shuttle"), None)
    assert shuttle is not None and shuttle["category"] == "Travel"

    # Unseen worldwide item skips local catalog and flows cleanly to Gemini RAG.
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json", return_value={
             "description": "Sennheiser Studio Headphones",
             "amount": -14500.0,
             "txn_type": "debit",
             "category": "Shopping",
             "payment_method": "Credit Card",
             "date": "2027-01-01",
             "quantity": 1,
         }) as mock_world:
        world_res = client.post("/api/parse-nl", json={"text": "sennheiser studio headphones 14500"})
    assert mock_world.call_count == 1
    assert world_res.json()["parser_source"] == "gemini_rag"
    assert world_res.json()["description"] == "Sennheiser Studio Headphones"

    # Multi-fragment inputs must NOT leak unguarded legacy Gemini calls from parser.py.
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json") as mock_frag:
        client.post("/api/parse-nl", json={"text": "sennheiser hd560s headphones 14500"})
    mock_frag.assert_not_called()

    # Gemini returning "Transportation" is normalized cleanly to "Travel".
    draft = {
        "kind": "single",
        "description": "Tokyo Shinkansen",
        "amount": -8500.0,
        "txn_type": "debit",
        "category": "Other",
        "payment_method": "",
        "date": "2027-01-01",
        "quantity": 1,
        "price": 8500.0,
    }
    with patch("ai.is_enabled", return_value=True), \
         patch("ai.chat_json", return_value={
             "description": "Tokyo Shinkansen",
             "amount": -8500.0,
             "txn_type": "debit",
             "category": "Transportation",
             "payment_method": "Credit Card",
             "date": "2027-01-01",
             "quantity": 1,
         }):
        out = nl_rag.refine_with_gemini_rag("tokyo shinkansen 8500", draft, _history())
    assert out["category"] == "Travel"
