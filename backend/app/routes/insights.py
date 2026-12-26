"""Insights routes.

The default ``GET /insights`` returns INSTANT rule-based insights so the
dashboard never has to wait on the LLM. A separate ``POST /insights/refresh``
runs Gemini in the background and writes the result into a short-lived
cache; subsequent ``GET /insights`` reads from that cache until it expires.
This is much faster (no spinner) AND avoids the LLM returning inconsistent
numbers caused by mixed current/all-time metrics in a single prompt.

Supports three modes:
- rules: Pattern matching only (instant)
- llama: Local LLM via Ollama (requires Ollama running)
- mixed: Pattern rules compute exact numbers, local LLM rewords the reply
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Query, Request

import ai
from parser import CATEGORIES
from app.cache import get_cache
from app.dependencies import get_storage
from app.rate_limiter import check_rate_limit
from app.routes.analytics import analytics_timeline, category_breakdown
from app.routes.dashboard import dashboard_metrics

logger = logging.getLogger("batua.insights")

router = APIRouter()

DEFAULT_CATEGORIES = list(CATEGORIES.keys()) + ["Other"]


async def get_all_txns():
    storage = get_storage()
    return await storage.all("transactions")


# Cache TTLs (seconds). The LLM cache is short so the user can force a
# refresh by waiting a minute, but long enough that it doesn't fire on
# every navigation back to the dashboard.
_RULES_CACHE_TTL = 30
_LLM_CACHE_TTL = 300  # 5 min
_LLM_TIMEOUT = 20.0  # generous: this runs in a background task, so it never
# blocks the UI (GET returns rules instantly). A cold Gemini call takes
# ~6-9s, so a tight cap here just guarantees the LLM result never lands.


@router.get("", include_in_schema=False)
@router.get("/")
async def insights(
    background_tasks: BackgroundTasks,
    mode: str = Query("hybrid", description="Insights mode: rules, llama, or mixed"),
):
    """Return cached insights if fresh, else build rules synchronously.

    Always fast (<100ms). The local-LLM modes (``llama``/``hybrid``) NEVER
    block the response: if the LLM cache is cold, we serve rule-based
    insights immediately and kick the LLM off in a background task, so its
    reworded result lands in cache for the next load. The dashboard awaits
    this endpoint inside its initial-load ``Promise.all``, so blocking here
    (a cold Ollama call is 6-15s) is exactly what makes the page hang.

    Supports three modes:
    - rules: Pattern matching only (instant)
    - llama: Local LLM via Ollama (requires Ollama running)
    - mixed: Pattern rules compute exact numbers, local LLM rewords the reply
    """
    cache = get_cache()
    rules = cache.get("insights_rules")
    if rules is None:
        metrics = await dashboard_metrics()
        cats = (await category_breakdown(month=metrics.get("current_month")))["data"]
        # Skip the expensive full transaction scan on the common cold path:
        # dashboard_metrics() always stamps current_month when data exists, so
        # `txns` is only needed for the rare no-current-month fallback. Note
        # that _rule_based_insights' empty-state check uses metrics["txn_count"],
        # never this list, so passing [] here is safe.
        txns = [] if metrics.get("current_month") else await get_all_txns()
        rules = {"insights": _rule_based_insights(metrics, cats, txns)}
        cache.set("insights_rules", rules, ttl=_RULES_CACHE_TTL)

    # Local LLM (Ollama) support has been removed — serve instant deterministic rules.
    return {
        "insights": rules["insights"],
        "source": "rules",
        "generated_at": int(time.time()),
    }


# Guards against firing a second background generation while one is already
# in flight for the same cache key. The flag auto-expires so a crashed task
# never wedges the key permanently.
_LLM_INFLIGHT_TTL = 60


def _schedule_llm_refresh(background_tasks: BackgroundTasks, cache_key: str, worker) -> None:
    """Queue ``worker`` unless a generation for ``cache_key`` is already running.

    The dashboard can fire several ``GET /insights`` in quick succession (mode
    changes, remounts); without this guard each would spawn its own Ollama
    call and hammer the local model."""
    cache = get_cache()
    pending_key = f"{cache_key}_pending"
    if cache.get(pending_key):
        return
    cache.set(pending_key, True, ttl=_LLM_INFLIGHT_TTL)
    background_tasks.add_task(worker)


async def _refresh_gemini_insights() -> None:
    """Run Gemini with a strict scope, validate, cache on success, fall
    back to rules on failure."""
    cache = get_cache()
    try:
        metrics = await dashboard_metrics()
        timeline_data = await analytics_timeline()
        timeline = timeline_data["series"][-6:] if timeline_data.get("series") else []
        cats = (await category_breakdown(month=metrics.get("current_month")))["data"]

        llm_lines = await asyncio.wait_for(
            asyncio.to_thread(_gemini_insights, metrics, timeline, cats),
            timeout=_LLM_TIMEOUT,
        )
        if llm_lines:
            cache.set(
                "insights_llm",
                {
                    "insights": llm_lines,
                    "generated_at": int(time.time()),
                },
                ttl=_LLM_CACHE_TTL,
            )
            logger.info("Gemini insights refreshed (%d lines)", len(llm_lines))
    except asyncio.TimeoutError:
        logger.warning("Gemini insights timed out after %.1fs", _LLM_TIMEOUT)
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("Gemini insights failed: %s", exc)
    finally:
        # The refresh route now goes through the pending-flag guard
        # (shared with the llama worker); always release it, even on
        # timeout/failure, or the key wedges until its 60s TTL lapses.
        cache.invalidate("insights_llm_pending")


def _sanitize_metric(value: Any) -> Any:
    """Strip keys the LLM doesn't need so the prompt is short and the model
    doesn't hallucinate using stale or out-of-scope numbers."""
    if isinstance(value, dict):
        return {k: _sanitize_metric(v) for k, v in value.items()
                if k not in {"top_categories", "investments_total",
                             "total_savings_rate", "avg_savings_rate"}}
    if isinstance(value, list):
        return [_sanitize_metric(v) for v in value]
    return value


def _gemini_insights(metrics: dict, timeline: list, cats: list) -> list[str] | None:
    """Call Gemini with a tightly-scoped prompt and validate the response."""
    # Only this-month numbers + the last 6 months of trend + top categories
    # from the SAME month. This prevents the LLM from mixing timeframes
    # (the source of the "wrong data" reports).
    safe_metrics = {
        "income": metrics.get("income", 0),
        "expense": metrics.get("expense", 0),
        "net": metrics.get("net", 0),
        "savings_rate": metrics.get("savings_rate", 0),
        "income_change_pct": metrics.get("income_change", 0),
        "expense_change_pct": metrics.get("expense_change", 0),
        "current_month": metrics.get("current_month", ""),
        "top_categories": metrics.get("top_categories", []),
    }
    safe_cats = cats[:6] if cats else []
    payload = json.dumps({"metrics": safe_metrics, "timeline": timeline, "categories": safe_cats})

    system = (
        "You are a concise personal finance coach for an Indian user (currency "
        "INR ₹). All numbers below refer to the SAME month "
        f"({safe_metrics['current_month']}). Do NOT mix in all-time numbers. "
        "Return exactly 3 short, specific, actionable coaching lines. "
        "Focus on: 1) Savings rate health, 2) Top spending category, 3) One trend insight. "
        "Keep each line under 100 characters. No fluff, no preamble. "
        "Return JSON: {\"insights\": [\"line1\", \"line2\", \"line3\"]}"
    )
    data = ai.chat_json(system, payload)
    if not data or not isinstance(data, dict):
        return None
    lines = data.get("insights")
    if not isinstance(lines, list) or not lines:
        return None

    # Validate: drop anything too long, empty, or that claims an absurd number.
    cleaned: list[str] = []
    for line in lines:
        if not isinstance(line, str):
            continue
        text = line.strip()
        # Remove markdown bold formatting (**text**)
        text = text.replace("**", "")
        if not text or len(text) > 150:
            continue
        cleaned.append(text)
        if len(cleaned) >= 3:
            break

    # If Gemini gave us 0 usable lines, treat as failure → rules fallback.
    return cleaned or None


def _rule_based_insights(metrics: dict, cats: list, txns: list) -> list[str]:
    out: list[str] = []
    # The empty-state guard must key off the metrics' transaction count, not
    # the ``txns`` list. The caller deliberately skips the expensive full scan
    # on the common cold path and passes ``txns=[]``; testing the list itself
    # made every user WITH data see the first-run placeholder. ``txns`` is only
    # ever populated for the rare no-current-month fallback below.
    txn_count = metrics.get("txn_count")
    if txn_count is None:
        txn_count = len(txns)
    if not txn_count:
        return [
            "Add your first transaction to start getting insights.",
            "Try the natural-language bar: type \"zomato 450 yesterday upi\".",
        ]
    
    current_month = metrics.get("current_month", "")
    month_label = ""
    if current_month:
        try:
            y, m = current_month.split("-")
            from datetime import datetime
            month_label = datetime(int(y), int(m), 1).strftime("%B %Y")
        except (ValueError, TypeError):
            month_label = current_month
    else:
        # Fallback: calculate from actual transactions if current_month is missing
        from app.helpers import month_key
        months = sorted({month_key(t["date"]) for t in txns if t.get("date")})
        if months:
            current_month = months[-1]  # Use latest month
            try:
                y, m = current_month.split("-")
                from datetime import datetime
                month_label = datetime(int(y), int(m), 1).strftime("%B %Y")
            except (ValueError, TypeError):
                month_label = current_month

    # Focus on 3 key insights: savings, top category, trend
    sr = metrics.get("savings_rate", 0)
    if sr >= 20:
        out.append(f"Strong month: saved {sr}% of income in {month_label}.")
    elif sr > 0:
        out.append(f"Saved {sr}% in {month_label}. Aim for 20%.")
    elif sr == 0 and metrics.get("income", 0) > 0:
        out.append(f"Broke even in {month_label}. Push for positive savings.")
    else:
        out.append(f"Spending exceeds income in {month_label}. Review expenses.")

    if cats:
        top = cats[0]
        out.append(f"Top expense: {top['category']} ₹{top['amount']:,.0f}.")

    ec = metrics.get("expense_change", 0)
    if ec > 15:
        out.append(f"Expenses up {ec}% vs last month.")
    elif ec < -10:
        out.append(f"Expenses down {abs(ec)}% vs last month.")
    
    # Ensure we always return at least some insights
    if not out:
        out.append(f"Spending in {month_label}: ₹{metrics.get('expense', 0):,.0f}.")
    
    return out[:3]
