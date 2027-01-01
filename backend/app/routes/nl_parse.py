"""Natural language parsing routes.

The parser helpers are synchronous and offloaded to worker threads so the
FastAPI event loop remains completely non-blocking. ``nl_rag`` resolves entries
local-first (ledger history, LRU+TTL cache, curated Indian catalog/typo fixes)
and only calls Gemini under strict RPM/TPM/concurrency budgets.
"""
import asyncio
import logging
from datetime import datetime

from fastapi import APIRouter, HTTPException, Query
import local_catalog
import nl_rag
from app.dependencies import get_storage
from app.models import NLRequest, BulkNLRequest
from parser import parse_nl_input, parse_bulk_lines, parse_recurring, parse_voice_input

logger = logging.getLogger("batua.routes.nl_parse")
router = APIRouter()


async def _load_rag_context() -> tuple[list[dict], list[str]]:
    """Fetch user transactions and custom categories for local-first RAG."""
    try:
        storage = get_storage()
        transactions = await storage.all("transactions")
    except Exception:
        transactions = []
    try:
        storage = get_storage()
        custom_docs = await storage.all("custom_categories")
        custom_cats = [
            str(doc.get("name")).strip()
            for doc in custom_docs
            if doc.get("name")
        ]
    except Exception:
        custom_cats = []
    return transactions, custom_cats


@router.get("/parse-nl/suggest")
async def parse_nl_suggest(
    q: str = Query(default="", max_length=120),
    limit: int = Query(default=6, ge=1, le=12),
):
    """Instant local-only product/brand suggestions (0 Gemini calls, 0 DB scans)."""
    items = local_catalog.suggest_items(q, limit=limit)
    return {"items": items, "source": "local_catalog"}


@router.get("/parse-nl/quota")
async def parse_nl_quota():
    """Expose non-sensitive NL quota, cache, and local-resolution counters."""
    return nl_rag.quota_status()


@router.post("/parse-nl")
async def parse_nl(payload: NLRequest):
    text = (payload.text or "").strip()
    if not text:
        raise HTTPException(400, "Empty input")
    try:
        if payload.force_recurring:
            draft = await asyncio.to_thread(parse_recurring, text, allow_gemini=False)
        else:
            draft = await asyncio.to_thread(parse_nl_input, text, allow_gemini=False)

        if not draft.get("fragments"):
            txns, custom_cats = await _load_rag_context()
            draft = await asyncio.to_thread(
                nl_rag.refine_with_gemini_rag,
                text,
                draft,
                txns,
                custom_categories=custom_cats,
            )
        return draft
    except Exception as exc:
        logger.error("Error parsing NL text %r: %s", text[:60], exc, exc_info=True)
        return {
            "kind": "single",
            "description": text[:60],
            "amount": 0.0,
            "date": datetime.now().strftime("%Y-%m-%d"),
            "category": "Other",
            "payment_method": "",
            "quantity": 1,
            "txn_type": "debit",
        }


@router.post("/parse-nl/bulk")
async def parse_nl_bulk(payload: BulkNLRequest):
    text = (payload.text or "").strip()
    if not text:
        raise HTTPException(400, "Empty input")
    try:
        items = await asyncio.to_thread(parse_bulk_lines, text, allow_gemini=False)
        return {"items": items}
    except Exception as exc:
        logger.error("Error parsing bulk NL text: %s", exc, exc_info=True)
        return {"items": []}


@router.post("/parse-nl/voice")
async def parse_nl_voice(payload: BulkNLRequest):
    text = (payload.text or "").strip()
    if not text:
        raise HTTPException(400, "Empty input")
    try:
        items = await asyncio.to_thread(parse_voice_input, text, allow_gemini=False)
        if len(items) == 1 and not items[0].get("fragments"):
            txns, custom_cats = await _load_rag_context()
            items[0] = await asyncio.to_thread(
                nl_rag.refine_with_gemini_rag,
                text,
                items[0],
                txns,
                custom_categories=custom_cats,
            )
        return {"items": items}
    except Exception as exc:
        logger.error("Error parsing voice NL text: %s", exc, exc_info=True)
        return {"items": []}
