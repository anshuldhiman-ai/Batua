"""Local-first, quota-safe RAG + Gemini refinement for NL transaction parsing.

Resolution order (strictly stops at the first confident hit so Gemini input
tokens stay tiny and stable even at 30+ transactions per second):
  1. ``local_history`` — exact match against the user's own past ledger (0 tokens).
  2. ``local_cache``   — thread-safe LRU+TTL cache of prior Gemini results (0 tokens).
  3. ``local_catalog`` — curated Indian brands/items & typo dictionary (0 tokens).
  4. ``gemini_rag``    — compact, token-budgeted Gemini call guarded by
                         sliding-window RPM, TPM, and max in-flight limits.
                         If saturated, returns immediately with
                         ``parser_source = "local_rate_limited"``.

The deterministic regex parser (``parser.py``) always runs first and is never
altered.
"""
from __future__ import annotations

import copy
import logging
import math
import os
import re
import threading
import time
from collections import OrderedDict, deque
from datetime import datetime
from typing import Any

import ai
import local_catalog
from parser import CATEGORIES

logger = logging.getLogger("batua.nl_rag")

DEFAULT_CATEGORIES: list[str] = list(CATEGORIES.keys()) + ["Other"]
_CATEGORY_ALIASES: dict[str, str] = {
    "transportation": "Travel",
    "transport": "Travel",
    "healthcare": "Health",
}

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset({
    "rs", "inr", "rupee", "rupees", "paid", "pay", "spent", "spend", "got",
    "received", "from", "to", "for", "on", "at", "in", "by", "of", "the",
    "and", "aur", "via", "with", "today", "yesterday", "kal", "aaj", "month",
    "upi", "cash", "card", "online", "debit", "credit", "neft", "imps",
})
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_PRICE_TEXT_RE = re.compile(r"^[0-9+\-*/().\s₹]+$")

# --------------------------------------------------------------------------- #
# Cache & sliding-window quota state (protects Gemini even at 30+ TPS)
# --------------------------------------------------------------------------- #
_WINDOW_SECONDS = 60.0
_CACHE_TTL_SECONDS = 6 * 3600.0
_MAX_CACHE_ENTRIES = 1000
_MAX_USER_INPUT_CHARS = 240
_MAX_RAG_EXAMPLES = 4
_MAX_CATEGORIES_IN_PROMPT = 32
_MAX_METHODS_IN_PROMPT = 16


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, str(default)))
    except (TypeError, ValueError):
        return default


_lock = threading.Lock()
_cache: OrderedDict[tuple[str, bool, int], tuple[float, dict[str, str]]] = OrderedDict()
_req_times: deque[float] = deque()
_token_events: deque[tuple[float, int]] = deque()
_in_flight = 0
_stats = {
    "local_history_hits": 0,
    "local_cache_hits": 0,
    "local_catalog_hits": 0,
    "gemini_calls": 0,
    "rate_limited": 0,
}


def reset_quota_state() -> None:
    """Clear cache, sliding-window buckets, and counters (used in tests)."""
    global _in_flight
    with _lock:
        _cache.clear()
        _req_times.clear()
        _token_events.clear()
        _in_flight = 0
        for key in _stats:
            _stats[key] = 0


def _prune_window(now: float) -> None:
    cutoff = now - _WINDOW_SECONDS
    while _req_times and _req_times[0] <= cutoff:
        _req_times.popleft()
    while _token_events and _token_events[0][0] <= cutoff:
        _token_events.popleft()


def quota_status() -> dict[str, Any]:
    """Return non-sensitive live quota, cache, and local-resolution metrics."""
    now = time.monotonic()
    with _lock:
        _prune_window(now)
        tpm_used = sum(tok for _, tok in _token_events)
        return {
            "rpm_used": len(_req_times),
            "rpm_limit": _env_int("NL_GEMINI_MAX_RPM", 12),
            "tpm_used": tpm_used,
            "tpm_limit": _env_int("NL_GEMINI_MAX_TPM", 10000),
            "in_flight": _in_flight,
            "max_in_flight": _env_int("NL_GEMINI_MAX_IN_FLIGHT", 2),
            "cache_size": len(_cache),
            **_stats,
        }


def _estimate_tokens(text: str) -> int:
    # Conservative approximation (chars / 4) plus framing overhead buffer.
    return (len(text) // 4) + 32


def _try_acquire_gemini_slot(est_tokens: int) -> bool:
    """Atomically reserve one Gemini RPM/TPM slot, or refuse immediately."""
    global _in_flight
    max_rpm = _env_int("NL_GEMINI_MAX_RPM", 12)
    max_tpm = _env_int("NL_GEMINI_MAX_TPM", 10000)
    max_in_flight = max(1, _env_int("NL_GEMINI_MAX_IN_FLIGHT", 2))
    if max_rpm <= 0 or max_tpm <= 0:
        with _lock:
            _stats["rate_limited"] += 1
        return False

    now = time.monotonic()
    with _lock:
        _prune_window(now)
        tpm_used = sum(tok for _, tok in _token_events)
        if (
            _in_flight >= max_in_flight
            or len(_req_times) >= max_rpm
            or (tpm_used + est_tokens) > max_tpm
        ):
            _stats["rate_limited"] += 1
            return False
        _req_times.append(now)
        _token_events.append((now, est_tokens))
        _in_flight += 1
        _stats["gemini_calls"] += 1
        return True


def _release_gemini_slot() -> None:
    global _in_flight
    with _lock:
        if _in_flight > 0:
            _in_flight -= 1


def _cache_get(key: tuple[str, bool, int]) -> dict[str, str] | None:
    now = time.monotonic()
    with _lock:
        hit = _cache.get(key)
        if not hit:
            return None
        ts, payload = hit
        if (now - ts) > _CACHE_TTL_SECONDS:
            _cache.pop(key, None)
            return None
        _cache.move_to_end(key)
        _stats["local_cache_hits"] += 1
        return dict(payload)


def _cache_set(key: tuple[str, bool, int], payload: dict[str, str]) -> None:
    if not key[0]:
        return
    now = time.monotonic()
    with _lock:
        _cache[key] = (now, dict(payload))
        _cache.move_to_end(key)
        while len(_cache) > _MAX_CACHE_ENTRIES:
            _cache.popitem(last=False)


# --------------------------------------------------------------------------- #
# Lexical RAG retrieval & field validation helpers
# --------------------------------------------------------------------------- #
def _tokens(text: str) -> set[str]:
    return {
        tok
        for tok in _TOKEN_RE.findall((text or "").lower())
        if len(tok) >= 2 and not tok.isdigit() and tok not in _STOPWORDS
    }


def retrieve_similar_transactions(
    query: str,
    transactions: list[dict[str, Any]],
    limit: int = _MAX_RAG_EXAMPLES,
) -> list[dict[str, Any]]:
    """Retrieve diverse past transactions most similar to ``query``."""
    q_low = (query or "").strip().lower()
    q_tokens = _tokens(q_low)
    if not transactions:
        return []

    scored: list[tuple[float, str, dict[str, Any]]] = []
    for txn in transactions:
        desc = str(txn.get("description") or "").strip()
        if not desc:
            continue
        desc_low = desc.lower()
        notes_low = str(txn.get("notes") or "").lower()
        cat_low = str(txn.get("category") or "").lower()
        d_tokens = _tokens(f"{desc_low} {notes_low} {cat_low}")

        score = 0.0
        if q_tokens and d_tokens:
            overlap = q_tokens & d_tokens
            if overlap:
                score += (len(overlap) / len(q_tokens)) * 3.0
                score += len(overlap) * 0.5
        if desc_low and desc_low in q_low:
            score += 3.5
        elif q_tokens:
            for tok in q_tokens:
                if len(tok) >= 3 and tok in desc_low:
                    score += 1.25
        if score <= 0:
            continue
        scored.append((score, str(txn.get("date") or ""), txn))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)

    seen: set[tuple[str, str, str]] = set()
    picked: list[dict[str, Any]] = []
    for _, _, txn in scored:
        amt = float(txn.get("amount") or 0)
        txn_type = "credit" if amt > 0 else "debit"
        sig = (
            str(txn.get("description") or "").strip().lower(),
            str(txn.get("category") or "Other").strip().lower(),
            txn_type,
        )
        if sig in seen:
            continue
        seen.add(sig)
        picked.append(txn)
        if len(picked) >= limit:
            break
    return picked


def _signed_amount(magnitude: float, txn_type: str) -> float:
    mag = abs(magnitude)
    if mag == 0:
        return 0.0
    return round(mag if txn_type == "credit" else -mag, 2)


def _apply_local_template(
    draft: dict[str, Any],
    *,
    description: str | None,
    category: str | None,
    txn_type: str | None,
    payment_method: str | None,
    allowed_categories: list[str],
    known_methods: list[str],
    source: str,
    rag_matches: int = 0,
) -> dict[str, Any]:
    out = copy.deepcopy(draft)
    if description and description.strip():
        out["description"] = description.strip()[:120]

    resolved_type = txn_type if txn_type in ("credit", "debit") else (
        "credit" if float(out.get("amount") or 0) > 0 else "debit"
    )
    out["txn_type"] = resolved_type
    signed = _signed_amount(float(out.get("amount") or 0), resolved_type)
    out["amount"] = signed

    if category:
        out["category"] = _normalize_category(
            category, allowed_categories, str(out.get("category") or "Other")
        )
    # Only fill payment_method from history/cache when the user did not write one.
    if payment_method and not str(out.get("payment_method") or "").strip():
        out["payment_method"] = _normalize_payment_method(
            payment_method, known_methods, ""
        )

    if out.get("kind") == "recurring":
        count = int(out.get("count") or len(out.get("months") or []))
        out["total"] = round(signed * count, 2)
    else:
        qty = max(1, min(int(out.get("quantity") or 1), 999))
        out["quantity"] = qty
        out["price"] = round(abs(signed) / qty, 2)

    out["parser_source"] = source
    out["rag_matches"] = rag_matches
    return out


def _match_local_history(
    raw_text: str,
    draft: dict[str, Any],
    transactions: list[dict[str, Any]],
) -> tuple[dict[str, Any], int] | None:
    """Return the most recent exact historical match respecting credit/debit."""
    if not transactions:
        return None
    item_q = local_catalog.extract_item_query(raw_text)
    draft_desc = str(draft.get("description") or "").strip().lower()
    targets = {t for t in (item_q, draft_desc) if len(t) >= 2}
    if not targets:
        return None

    income_hint = (
        local_catalog.has_income_hint(raw_text)
        or str(draft.get("txn_type") or "").lower() == "credit"
    )

    matches: list[tuple[str, dict[str, Any]]] = []
    for txn in transactions:
        desc = str(txn.get("description") or "").strip()
        if not desc:
            continue
        desc_low = desc.lower()
        if desc_low not in targets:
            continue
        amt = float(txn.get("amount") or 0)
        txn_type = "credit" if amt > 0 else "debit"
        if income_hint and txn_type != "credit":
            continue
        if not income_hint and txn_type == "credit" and "refund" not in desc_low and "cashback" not in desc_low:
            # Don't turn an ordinary debit entry into credit unless hinted.
            continue
        matches.append((str(txn.get("date") or ""), txn))

    if not matches:
        return None
    matches.sort(key=lambda row: row[0], reverse=True)
    return matches[0][1], len(matches)


def _valid_iso_date(value: Any, max_date: str) -> str | None:
    if not isinstance(value, str):
        return None
    s = value.strip()[:10]
    if not _DATE_RE.match(s):
        return None
    try:
        datetime.strptime(s, "%Y-%m-%d")
    except ValueError:
        return None
    if s > max_date:
        return max_date
    return s


def _normalize_category(value: Any, allowed: list[str], fallback: str) -> str:
    if not isinstance(value, str) or not value.strip():
        return fallback
    raw = value.strip()
    aliased = _CATEGORY_ALIASES.get(raw.lower(), raw)
    by_lower = {c.lower(): c for c in allowed}
    return by_lower.get(aliased.lower(), fallback)


def _normalize_payment_method(value: Any, known_methods: list[str], fallback: str) -> str:
    if not isinstance(value, str):
        return fallback
    raw = value.strip()
    if not raw:
        return fallback
    by_lower = {m.lower(): m for m in known_methods}
    return by_lower.get(raw.lower(), raw[:40])


def _format_rag_examples(examples: list[dict[str, Any]]) -> str:
    if not examples:
        return "None"
    lines: list[str] = []
    for txn in examples[:_MAX_RAG_EXAMPLES]:
        amt = float(txn.get("amount") or 0)
        txn_type = "credit" if amt > 0 else "debit"
        desc = str(txn.get("description") or "").strip()[:48]
        cat = str(txn.get("category") or "Other").strip()[:32]
        pm = str(txn.get("payment_method") or "").strip()[:24] or "none"
        lines.append(f"- {desc} | {txn_type} | {cat} | {pm}")
    return "\n".join(lines)


def _merge_refined(
    draft: dict[str, Any],
    refined: dict[str, Any],
    allowed_categories: list[str],
    known_methods: list[str],
    today_str: str,
    rag_count: int,
) -> dict[str, Any]:
    out = copy.deepcopy(draft)

    desc = refined.get("description")
    if isinstance(desc, str) and desc.strip():
        out["description"] = desc.strip()[:120]

    raw_type = str(refined.get("txn_type") or "").strip().lower()
    if raw_type not in ("credit", "debit"):
        raw_amt_hint = refined.get("amount")
        if isinstance(raw_amt_hint, (int, float)) and math.isfinite(raw_amt_hint) and raw_amt_hint != 0:
            raw_type = "credit" if raw_amt_hint > 0 else "debit"
        else:
            raw_type = "credit" if float(out.get("amount") or 0) > 0 else "debit"
    out["txn_type"] = raw_type

    base_abs = abs(float(out.get("amount") or 0))
    raw_amt = refined.get("amount")
    try:
        parsed_abs = abs(float(raw_amt))
        if not math.isfinite(parsed_abs):
            parsed_abs = base_abs
    except (TypeError, ValueError):
        parsed_abs = base_abs
    if parsed_abs == 0 and base_abs > 0:
        parsed_abs = base_abs
    signed = _signed_amount(parsed_abs, raw_type)
    out["amount"] = signed

    out["category"] = _normalize_category(
        refined.get("category"),
        allowed_categories,
        str(out.get("category") or "Other"),
    )
    out["payment_method"] = _normalize_payment_method(
        refined.get("payment_method"),
        known_methods,
        str(out.get("payment_method") or ""),
    )

    notes = refined.get("notes")
    if isinstance(notes, str) and notes.strip():
        out["notes"] = notes.strip()[:240]

    if out.get("kind") == "recurring":
        count = int(out.get("count") or len(out.get("months") or []))
        out["total"] = round(signed * count, 2)
    else:
        valid_date = _valid_iso_date(refined.get("date"), today_str)
        if valid_date:
            out["date"] = valid_date

        try:
            qty = int(refined.get("quantity") or out.get("quantity") or 1)
        except (TypeError, ValueError):
            qty = int(out.get("quantity") or 1)
        qty = max(1, min(qty, 999))
        out["quantity"] = qty
        out["price"] = round(abs(signed) / qty, 2)

        existing_pt = str(out.get("price_text") or "").strip()
        cand_pt = str(refined.get("price_text") or "").strip()
        if existing_pt:
            out["price_text"] = existing_pt
        elif cand_pt and len(cand_pt) <= 40 and _PRICE_TEXT_RE.match(cand_pt):
            out["price_text"] = cand_pt

    out["parser_source"] = "gemini_rag"
    out["rag_matches"] = rag_count
    return out


# --------------------------------------------------------------------------- #
# Main entry point (local-first, then quota-guarded Gemini RAG)
# --------------------------------------------------------------------------- #
def refine_with_gemini_rag(
    raw_text: str,
    draft: dict[str, Any],
    transactions: list[dict[str, Any]],
    *,
    custom_categories: list[str] | None = None,
    today: datetime | None = None,
) -> dict[str, Any]:
    """Resolve a parsed transaction draft local-first, calling Gemini only last.

    Always leaves ``draft["fragments"]`` untouched so multi-item split mode
    remains deterministic.
    """
    if not (raw_text or "").strip() or not isinstance(draft, dict):
        return draft
    if draft.get("fragments"):
        return draft

    # Prioritize user custom categories first so they are never truncated.
    allowed_categories = list(
        dict.fromkeys([*(c for c in (custom_categories or []) if c), *DEFAULT_CATEGORIES])
    )
    known_methods = sorted(
        {
            str(t.get("payment_method") or "").strip()
            for t in transactions
            if str(t.get("payment_method") or "").strip()
        }
    )

    # 1. Local History exact match (0 ms, 0 tokens).
    hist_match = _match_local_history(raw_text, draft, transactions)
    if hist_match is not None:
        txn, count = hist_match
        with _lock:
            _stats["local_history_hits"] += 1
        amt = float(txn.get("amount") or 0)
        return _apply_local_template(
            draft,
            description=str(txn.get("description") or "").strip(),
            category=str(txn.get("category") or "Other").strip(),
            txn_type="credit" if amt > 0 else "debit",
            payment_method=str(txn.get("payment_method") or "").strip(),
            allowed_categories=allowed_categories,
            known_methods=known_methods,
            source="local_history",
            rag_matches=count,
        )

    # 2. Local LRU + TTL cache (0 ms, 0 tokens).
    item_key = local_catalog.extract_item_query(raw_text) or str(draft.get("description") or "").strip().lower()
    income_hint = (
        local_catalog.has_income_hint(raw_text)
        or str(draft.get("txn_type") or "").lower() == "credit"
    )
    cat_sig = hash(tuple(sorted(c.lower() for c in (custom_categories or []) if c)))
    cache_key = (item_key[:80], income_hint, cat_sig)
    cached = _cache_get(cache_key)
    if cached is not None:
        return _apply_local_template(
            draft,
            description=cached.get("description"),
            category=cached.get("category"),
            txn_type=cached.get("txn_type"),
            payment_method=cached.get("payment_method"),
            allowed_categories=allowed_categories,
            known_methods=known_methods,
            source="local_cache",
        )

    # 3. Local Curated Catalog + typo dictionary (0 ms, 0 tokens).
    cat_hit = local_catalog.match_catalog_entry(raw_text, draft)
    if cat_hit is not None:
        with _lock:
            _stats["local_catalog_hits"] += 1
        return _apply_local_template(
            draft,
            description=cat_hit["description"],
            category=cat_hit["category"],
            txn_type=cat_hit["txn_type"],
            payment_method=None,
            allowed_categories=allowed_categories,
            known_methods=known_methods,
            source="local_catalog",
        )

    # 4. Stop here when Gemini is disabled.
    if not ai.is_enabled():
        return draft

    # Build a compact, token-bounded prompt for Gemini.
    today_dt = today or datetime.now()
    today_str = today_dt.strftime("%Y-%m-%d")
    similar = retrieve_similar_transactions(raw_text, transactions, limit=_MAX_RAG_EXAMPLES)
    compact_cats = allowed_categories[:_MAX_CATEGORIES_IN_PROMPT]
    compact_methods = (known_methods or ["UPI", "Cash", "Card", "Net Banking"])[:_MAX_METHODS_IN_PROMPT]
    clipped_input = raw_text.strip()[:_MAX_USER_INPUT_CHARS]

    system = (
        "Normalize any worldwide personal finance entry (INR) — products, brands, merchants, services, or Hinglish. "
        "Fix spelling/typos and use clean brand/product names (e.g. maggie->Nestlé Maggi, zometo->Zomato). "
        "Match user's RAG style. "
        "Always use Travel for commute, cabs, autos, metro, buses, trains, flights, tolls, hotels, and trips. "
        "txn_type: credit for income/salary/refund/cashback/received; debit for spend/paid. "
        "amount: positive for credit, negative for debit. "
        "category must match ALLOWED. Never invent future dates past TODAY. "
        "Return minified JSON keys: description,amount,txn_type,category,payment_method,date,quantity,price_text,notes."
    )
    compact_draft = {
        k: draft.get(k)
        for k in ("description", "amount", "txn_type", "category", "payment_method", "date", "quantity")
        if draft.get(k) not in (None, "")
    }
    prompt = (
        f"TODAY:{today_str}\n"
        f"ALLOWED:{','.join(compact_cats)}\n"
        f"METHODS:{','.join(compact_methods)}\n"
        f"RAG:\n{_format_rag_examples(similar)}\n"
        f"DRAFT:{compact_draft}\n"
        f"INPUT:{clipped_input!r}"
    )

    est_tokens = _estimate_tokens(system + prompt)
    if not _try_acquire_gemini_slot(est_tokens):
        out = copy.deepcopy(draft)
        out["parser_source"] = "local_rate_limited"
        out["rag_matches"] = len(similar)
        return out

    try:
        refined = ai.chat_json(
            system,
            prompt,
            timeout=6.0,
            temperature=0.1,
            max_output_tokens=220,
            fast_thinking=True,
        )
    except Exception as exc:
        logger.debug("Gemini RAG parse failed: %s", exc)
        return draft
    finally:
        _release_gemini_slot()

    if not isinstance(refined, dict) or not refined:
        return draft

    merged = _merge_refined(
        draft,
        refined,
        allowed_categories,
        known_methods,
        today_str,
        len(similar),
    )

    # Save reusable normalized merchant/item mapping locally so repeat hits cost 0 tokens.
    _cache_set(
        cache_key,
        {
            "description": str(merged.get("description") or ""),
            "category": str(merged.get("category") or "Other"),
            "txn_type": str(merged.get("txn_type") or "debit"),
            "payment_method": str(merged.get("payment_method") or ""),
        },
    )
    return merged
