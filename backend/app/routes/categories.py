"""Categories route."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from parser import CATEGORIES, PAYMENT_METHODS
from app.dependencies import get_storage
from app.cache import invalidate_analytics_cache

router = APIRouter()

DEFAULT_CATEGORIES = list(CATEGORIES.keys()) + ["Other"]
LEGACY_CATEGORY_MERGES = {"Transportation": "Travel"}


async def merge_legacy_categories(storage) -> int:
    """Idempotently merge legacy categories (e.g. Transportation -> Travel)."""
    updated = 0
    for old_name, new_name in LEGACY_CATEGORY_MERGES.items():
        try:
            updated += int(
                await storage.update_many(
                    "transactions", {"category": old_name}, {"category": new_name}
                )
                or 0
            )
        except Exception:
            pass
        try:
            budgets = await storage.all("budgets")
            existing_new = next((b for b in budgets if b.get("category") == new_name), None)
            for b in budgets:
                if b.get("category") == old_name:
                    if existing_new is None:
                        await storage.update("budgets", b["id"], {"category": new_name})
                        existing_new = b
                    else:
                        combined = float(existing_new.get("limit") or 0) + float(b.get("limit") or 0)
                        await storage.update("budgets", existing_new["id"], {"limit": combined})
                        existing_new["limit"] = combined
                        await storage.delete("budgets", b["id"])
        except Exception:
            pass
        try:
            goals = await storage.all("goals")
            for g in goals:
                if g.get("category") == old_name:
                    await storage.update("goals", g["id"], {"category": new_name})
        except Exception:
            pass
        try:
            custom = await storage.all("custom_categories")
            for c in custom:
                if c.get("name") == old_name:
                    await storage.delete("custom_categories", c["id"])
        except Exception:
            pass
    if updated:
        invalidate_analytics_cache()
    return updated


class CategoryCreate(BaseModel):
    name: str


class CategoryRename(BaseModel):
    old_name: str
    new_name: str


class CategoryDelete(BaseModel):
    name: str
    reassign_to: str


@router.get("", include_in_schema=False)
@router.get("/")
async def categories():
    """Get all categories (default + custom + used)."""
    storage = get_storage()
    # DISTINCT on the category column — a full scan just to
    # build this set was the slowest endpoint in the app.
    try:
        used = {c for c in await storage.distinct("transactions", "category") if c}
    except (RuntimeError, ValueError, AttributeError):
        used = set()

    if any(legacy in used for legacy in LEGACY_CATEGORY_MERGES):
        await merge_legacy_categories(storage)
        used = {LEGACY_CATEGORY_MERGES.get(c, c) for c in used}

    # Get custom categories from storage if they exist
    custom_cats = []
    try:
        custom = await storage.all("custom_categories")
        custom_cats = [c.get("name") for c in custom if c.get("name")]
    except (RuntimeError, ValueError, KeyError):
        pass

    allc = list(dict.fromkeys(DEFAULT_CATEGORIES + sorted(custom_cats) + sorted(used)))
    return {"categories": allc, "custom": custom_cats}


@router.get("/payment-methods")
async def payment_methods():
    """The recognised payment methods (UPI, Cash, Net Banking, …).

    Single source of truth is the backend's ``PAYMENT_METHODS`` dict so the
    parse preview's payment picker can't drift from what the parser detects.
    """
    return {"methods": list(PAYMENT_METHODS.keys())}


@router.post("/add")
async def add_category(payload: CategoryCreate):
    """Add a custom category."""
    if not payload.name or not payload.name.strip():
        raise HTTPException(400, "Category name cannot be empty")
    
    name = payload.name.strip()
    if name in DEFAULT_CATEGORIES:
        raise HTTPException(400, f"'{name}' is already a default category")
    
    storage = get_storage()
    
    # Check if already exists
    try:
        existing = await storage.all("custom_categories")
        if any(c.get("name") == name for c in existing):
            raise HTTPException(400, f"Category '{name}' already exists")
    except HTTPException:
        raise
    except (RuntimeError, ValueError, KeyError):
        pass
    
    # Add custom category
    import uuid
    await storage.insert("custom_categories", {
        "id": str(uuid.uuid4()),
        "name": name
    })
    
    invalidate_analytics_cache()
    return {"name": name, "status": "added"}


@router.post("/rename")
async def rename_category(payload: CategoryRename):
    """Rename a category and update all transactions using it using bulk update."""
    if not payload.old_name or not payload.new_name:
        raise HTTPException(400, "Category names cannot be empty")
    
    old_name = payload.old_name.strip()
    new_name = payload.new_name.strip()
    
    if old_name in DEFAULT_CATEGORIES:
        raise HTTPException(400, f"Cannot rename default category '{old_name}'")
    
    if old_name == new_name:
        raise HTTPException(400, "Old and new names are the same")
    
    storage = get_storage()
    
    # Update custom category
    try:
        custom = await storage.all("custom_categories")
        cat_to_update = next((c for c in custom if c.get("name") == old_name), None)
        if not cat_to_update:
            raise HTTPException(404, f"Custom category '{old_name}' not found")

        await storage.update("custom_categories", cat_to_update["id"], {"name": new_name})
    except HTTPException:
        raise
    except (RuntimeError, ValueError, KeyError):
        raise HTTPException(404, f"Custom category '{old_name}' not found")
    
    # Update all transactions with this category using bulk update
    updated_count = await storage.update_many("transactions", {"category": old_name}, {"category": new_name})
    
    # Invalidate analytics cache after bulk update
    invalidate_analytics_cache()
    
    return {"old_name": old_name, "new_name": new_name, "transactions_updated": updated_count}


@router.post("/delete")
async def delete_category(payload: CategoryDelete):
    """Delete a custom category and reassign its transactions using bulk update."""
    if not payload.name or not payload.reassign_to:
        raise HTTPException(400, "Category names cannot be empty")
    
    name = payload.name.strip()
    reassign_to = payload.reassign_to.strip()
    
    if name in DEFAULT_CATEGORIES:
        raise HTTPException(400, f"Cannot delete default category '{name}'")
    
    if name == reassign_to:
        raise HTTPException(400, "Cannot reassign to the same category being deleted")
    
    storage = get_storage()
    
    # Delete custom category
    try:
        custom = await storage.all("custom_categories")
        cat_to_delete = next((c for c in custom if c.get("name") == name), None)
        if not cat_to_delete:
            raise HTTPException(404, f"Custom category '{name}' not found")

        await storage.delete("custom_categories", cat_to_delete["id"])
    except HTTPException:
        raise
    except (RuntimeError, ValueError, KeyError):
        raise HTTPException(404, f"Custom category '{name}' not found")
    
    # Reassign all transactions with this category using bulk update
    reassigned_count = await storage.update_many("transactions", {"category": name}, {"category": reassign_to})
    
    # Invalidate analytics cache after bulk update
    invalidate_analytics_cache()
    
    return {"deleted": name, "reassigned_to": reassign_to, "transactions_reassigned": reassigned_count}
