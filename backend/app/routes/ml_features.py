"""ML-powered features endpoints."""
import logging
import uuid

from fastapi import APIRouter, HTTPException, Query
from starlette.concurrency import run_in_threadpool
from app.dependencies import get_storage
from app.cache import get_cache, invalidate_analytics_cache
import ai
import ml_nlp
import ml_analytics
import ml_goals
import ml_rag
import chat_engine
from pydantic import BaseModel

logger = logging.getLogger("batua.ml_features")

router = APIRouter()


def _server_error(context: str, exc: Exception) -> HTTPException:
    """Log the full exception server-side and return a generic 500 to the
    client. The correlation ID lets a user quote the failure without us ever
    leaking exception text, stack traces, or internal paths in the response."""
    correlation_id = uuid.uuid4().hex[:12]
    logger.error("[%s] %s: %s", correlation_id, context, exc, exc_info=exc)
    return HTTPException(
        500,
        {
            "message": "Something went wrong processing your request.",
            "correlation_id": correlation_id,
        },
    )


class GoalCreate(BaseModel):
    name: str
    target_amount: float
    target_date: str
    current_amount: float = 0.0


class QuestionRequest(BaseModel):
    question: str
    # "auto" (default) / "hybrid" uses Gemini when a key is configured and
    # falls back to deterministic rules; "rules" stays strictly local.
    mode: str = "auto"
    # Optional — when present, the question is routed through chat_engine
    # for session memory + follow-up resolution. Omitted -> identical
    # behavior to before (no new I/O), for backward compatibility.
    session_id: str | None = None


@router.post("/parse-local")
async def parse_transaction_local(text: str):
    """Parse transaction using local ML (no external API)."""
    result = ml_nlp.parse_transaction_local(text)
    if not result:
        raise HTTPException(400, "Failed to parse transaction")
    return result


@router.post("/classify")
async def classify_transaction(description: str):
    """Classify transaction category using ML."""
    return ml_nlp.classify_transaction_detailed(description)


@router.post("/recategorize")
async def recategorize_transactions(apply: bool = Query(False)):
    """Suggest or apply high-confidence local category repairs for existing transactions."""
    storage = get_storage()
    transactions = await storage.all("transactions")
    changes = []

    descriptions = [
        txn.get("description", "")
        for txn in transactions
        if txn.get("description")
    ]
    detailed = ml_nlp.classify_many_detailed(descriptions)

    for txn in transactions:
        description = txn.get("description", "")
        current = txn.get("category") or "Other"
        if not description:
            continue
        result = detailed.get(description, {})
        category = result.get("category")
        confidence = float(result.get("confidence") or 0)
        source = result.get("source")
        if not category or category == "Other" or category == current:
            continue
        if source != "keyword" and confidence < 0.8:
            continue
        changes.append({
            "id": txn.get("id"),
            "description": description,
            "from": current,
            "to": category,
            "confidence": confidence,
            "source": source,
        })

    if apply:
        # One bulk update per target category instead of N sequential
        # locked single-row updates (each storage.update takes the
        # write lock and commits separately).
        by_target: dict[str, list[str]] = {}
        for change in changes:
            if change["id"]:
                by_target.setdefault(change["to"], []).append(change["id"])
        for target_category, ids in by_target.items():
            await storage.update_many(
                "transactions", {"id": {"$in": ids}}, {"category": target_category}
            )
        if changes:
            invalidate_analytics_cache()

    return {"apply": apply, "count": len(changes), "changes": changes[:100]}


@router.get("/ml-status")
async def ml_status():
    """Check if ML features are available."""
    parser = ml_nlp.get_nlp_parser()
    classifier = ml_nlp.get_classifier()
    
    gemini_on = ai.is_enabled()
    return {
        "nlp_parser_available": True,
        "nlp_parser_mode": "spacy" if parser and parser._initialized else "rules_fallback",
        "classifier_available": classifier._initialized if classifier else False,
        "gemini_available": gemini_on,
        "qa_llm_enabled": gemini_on,
        "qa_llm_model": ai.model_name() if gemini_on else None,
    }


@router.get("/spending-patterns")
async def analyze_spending_patterns():
    """Analyze spending patterns using ML.

    Cached briefly: the app preloads this (plus forecast and
    recommendations) on every mount, so an uncached miss re-runs a
    full-scan + ML pass each navigation. The ``analytics_`` prefix
    means transaction writes drop it (see invalidate_analytics_cache).
    """
    cache = get_cache()
    cached = cache.get("analytics_ml_patterns")
    if cached is not None:
        return cached
    try:
        storage = get_storage()
        transactions = await storage.all("transactions")
        analyzer = ml_analytics.get_pattern_analyzer()
        result = analyzer.analyze_patterns(transactions)
        cache.set("analytics_ml_patterns", result, ttl=60)
        return result
    except Exception as exc:
        raise _server_error("analyze spending patterns", exc) from exc


@router.get("/cash-flow-forecast")
async def forecast_cash_flow(months_ahead: int = Query(3, ge=1, le=12)):
    """Forecast cash flow for the next N months (cached 60s)."""
    cache = get_cache()
    cache_key = f"analytics_ml_forecast_{months_ahead}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    try:
        storage = get_storage()
        transactions = await storage.all("transactions")
        forecaster = ml_analytics.get_forecaster()
        result = forecaster.forecast_cash_flow(transactions, months_ahead)
        cache.set(cache_key, result, ttl=60)
        return result
    except Exception as exc:
        raise _server_error("forecast cash flow", exc) from exc


@router.post("/optimize-budget")
async def optimize_budgets(total_budget: float):
    """Suggest optimal budget allocations based on spending patterns."""
    storage = get_storage()
    transactions = await storage.all("transactions")
    
    optimizer = ml_analytics.get_budget_optimizer()
    recommendations = optimizer.optimize_budgets(transactions, total_budget)
    
    return recommendations


class GoalUpdate(BaseModel):
    name: str | None = None
    target_amount: float | None = None
    target_date: str | None = None
    current_amount: float | None = None


@router.get("/goals")
async def list_goals():
    """List all stored savings goals."""
    storage = get_storage()
    goals = await storage.all("goals")
    tracker = ml_goals.get_goal_tracker()
    enriched = []
    for g in goals:
        try:
            goal_data = tracker.create_goal(
                g.get("name", ""),
                g.get("target_amount", 0.0),
                g.get("target_date", ""),
                g.get("current_amount", 0.0)
            )
            goal_data["id"] = g["id"]
            if "created_at" in g:
                goal_data["created_at"] = g["created_at"]
            enriched.append(goal_data)
        except (ValueError, TypeError, KeyError):
            enriched.append(g)
    return enriched


@router.post("/goals")
async def create_goal(goal: GoalCreate):
    """Create a new savings goal."""
    tracker = ml_goals.get_goal_tracker()
    goal_data = tracker.create_goal(
        goal.name,
        goal.target_amount,
        goal.target_date,
        goal.current_amount
    )
    storage = get_storage()
    await storage.insert("goals", goal_data)
    return goal_data


@router.put("/goals/{goal_id}")
async def update_goal(goal_id: str, payload: GoalUpdate):
    """Update an existing goal."""
    storage = get_storage()
    existing = await storage.get("goals", goal_id)
    if not existing:
        raise HTTPException(404, "Goal not found")
    
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    updated = await storage.update("goals", goal_id, patch)
    
    tracker = ml_goals.get_goal_tracker()
    try:
        goal_data = tracker.create_goal(
            updated.get("name", ""),
            updated.get("target_amount", 0.0),
            updated.get("target_date", ""),
            updated.get("current_amount", 0.0)
        )
        goal_data["id"] = goal_id
        if "created_at" in updated:
            goal_data["created_at"] = updated["created_at"]
        return goal_data
    except Exception as exc:
        raise HTTPException(400, str(exc))


@router.delete("/goals/{goal_id}")
async def delete_goal(goal_id: str):
    """Delete a savings goal."""
    storage = get_storage()
    ok = await storage.delete("goals", goal_id)
    if not ok:
        raise HTTPException(404, "Goal not found")
    return {"deleted": 1}


@router.get("/goals/{goal_id}/predict")
async def predict_goal_completion(goal_id: str):
    """Predict if a goal will be met based on spending patterns."""
    storage = get_storage()
    goal = await storage.get("goals", goal_id)
    if not goal:
        raise HTTPException(404, "Goal not found")
    
    transactions = await storage.all("transactions")
    tracker = ml_goals.get_goal_tracker()
    
    try:
        enriched_goal = tracker.create_goal(
            goal.get("name", ""),
            goal.get("target_amount", 0.0),
            goal.get("target_date", ""),
            goal.get("current_amount", 0.0)
        )
        enriched_goal["id"] = goal_id
    except Exception as exc:
        raise HTTPException(400, f"Invalid goal metrics: {exc}")
        
    prediction = tracker.predict_goal_completion(enriched_goal, transactions)
    return prediction


@router.get("/goals/{goal_id}/impact")
async def analyze_spending_impact(goal_id: str):
    """Analyze how current spending impacts goal progress."""
    storage = get_storage()
    goal = await storage.get("goals", goal_id)
    if not goal:
        raise HTTPException(404, "Goal not found")
        
    transactions = await storage.all("transactions")
    tracker = ml_goals.get_goal_tracker()
    
    try:
        enriched_goal = tracker.create_goal(
            goal.get("name", ""),
            goal.get("target_amount", 0.0),
            goal.get("target_date", ""),
            goal.get("current_amount", 0.0)
        )
        enriched_goal["id"] = goal_id
    except Exception as exc:
        raise HTTPException(400, f"Invalid goal metrics: {exc}")
        
    impact = tracker.analyze_spending_impact(transactions, enriched_goal)
    return impact


@router.get("/recommendations")
async def get_recommendations():
    """Generate personalized savings recommendations (cached 60s)."""
    cache = get_cache()
    cached = cache.get("analytics_ml_recommendations")
    if cached is not None:
        return cached
    try:
        storage = get_storage()
        transactions = await storage.all("transactions")
        engine = ml_goals.get_recommendation_engine()
        result = engine.generate_recommendations(transactions)
        cache.set("analytics_ml_recommendations", result, ttl=60)
        return result
    except Exception as exc:
        raise _server_error("generate recommendations", exc) from exc


@router.get("/anomalies")
async def get_anomalies():
    """On-demand anomaly detection — never auto-pushed, only surfaced when asked."""
    try:
        storage = get_storage()
        transactions = await storage.all("transactions")
        detector = ml_analytics.get_anomaly_detector()
        return detector.detect_anomalies(transactions)
    except Exception as exc:
        raise _server_error("detect anomalies", exc) from exc


@router.post("/qa")
async def ask_question(request: QuestionRequest):
    """Answer a natural language question about finances.

    Without ``session_id``: identical to before — stateless single-turn
    answer, no new I/O. With ``session_id``: routes through ``chat_engine``
    for session memory, follow-up resolution, and intent tagging.
    """
    try:
        storage = get_storage()
        transactions = await storage.all("transactions")

        # Honor explicit "rules"; otherwise use Gemini ("hybrid"/"llm") when a
        # key is configured and gracefully fall back to deterministic rules.
        req_mode = (request.mode or "auto").strip().lower()
        if req_mode == "rules":
            mode = "rules"
        elif req_mode in ("llm", "hybrid"):
            mode = req_mode if ai.is_enabled() else "rules"
        else:
            mode = "hybrid" if ai.is_enabled() else "rules"

        if not request.session_id:
            qa = ml_rag.get_qa_system()
            # answer_question may call Gemini REST API — run it off the event
            # loop so concurrent requests stay responsive.
            return await run_in_threadpool(
                qa.answer_question, request.question, transactions, mode
            )

        session_id = request.session_id
        if not (1 <= len(session_id) <= 128):
            raise HTTPException(400, "Invalid session_id")

        session = await chat_engine.load_session(storage, session_id)
        result = await run_in_threadpool(
            chat_engine.process_turn, session, request.question, transactions, mode
        )
        await chat_engine.save_session(storage, session)
        return result
    except HTTPException:
        raise
    except Exception as exc:
        raise _server_error("answer question", exc) from exc


@router.get("/qa/suggestions")
async def get_qa_suggestions():
    """Get suggested questions to ask."""
    storage = get_storage()
    transactions = await storage.all("transactions")

    qa = ml_rag.get_qa_system()
    suggestions = qa.get_suggested_questions(transactions)

    return {"suggestions": suggestions}


@router.get("/chat/{session_id}")
async def get_chat_session(session_id: str):
    """Fetch a chat session's turn history (empty defaults if not found)."""
    storage = get_storage()
    session = await chat_engine.load_session(storage, session_id)
    return {"id": session["id"], "summary": session.get("summary", ""), "turns": session.get("turns", [])}


@router.delete("/chat/{session_id}")
async def reset_chat_session(session_id: str):
    """Clear a chat session's memory."""
    storage = get_storage()
    await chat_engine.delete_session(storage, session_id)
    return {"deleted": True}


@router.delete("/chat")
async def reset_all_chat_sessions():
    """Clear every chat session's memory.

    The Settings "Clear memory" action falls back to this when no session id
    is known (e.g. the user never opened the assistant) so the button is a
    real operation instead of a silent no-op.
    """
    storage = get_storage()
    cleared = await storage.clear(chat_engine.COLLECTION)
    return {"deleted": cleared}
