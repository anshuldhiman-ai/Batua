"""Local curated Indian brand, product, and merchant catalog for NL Quick Add.

Runs strictly in-memory with zero network calls and zero Gemini tokens so both
instant typing suggestions and common typo fixes resolve in under a millisecond.
"""
from __future__ import annotations

import difflib
import re
from dataclasses import dataclass
from typing import Any

from parser import INCOME_WORDS

@dataclass(frozen=True)
class CatalogItem:
    name: str
    category: str
    txn_type: str
    aliases: tuple[str, ...]


# Exact category names match backend/parser.py CATEGORIES keys.
CATALOG_ITEMS: tuple[CatalogItem, ...] = (
    # Noodles, instant food, soups
    CatalogItem("Nestlé Maggi Masala Noodles", "Snacks", "debit", ("maggi", "maggie", "maggiee", "magi", "maggi masala", "nestle maggi", "maggi noodles")),
    CatalogItem("Nestlé Maggi Atta Noodles", "Groceries", "debit", ("maggi atta", "maggie atta", "atta noodles", "nestle maggi atta")),
    CatalogItem("Nestlé Maggi Cuppa Noodles", "Snacks", "debit", ("maggi cuppa", "maggie cuppa", "cuppa noodles", "cup noodles")),
    CatalogItem("Nestlé Maggi Pazzta", "Groceries", "debit", ("maggi pazzta", "maggie pazzta", "pazzta", "maggi pasta")),
    CatalogItem("Sunfeast YiPPee! Noodles", "Snacks", "debit", ("yippee", "yipee", "yippe", "sunfeast yippee", "yippee noodles")),
    CatalogItem("Knorr Manchow Soup", "Snacks", "debit", ("knorr", "knor", "knorr soup", "manchow soup", "knorr manchow")),
    CatalogItem("Knorr Hot & Sour Soup", "Snacks", "debit", ("knorr hot sour", "hot and sour soup", "knorr hot and sour")),
    CatalogItem("Knorr Sweet Corn Soup", "Snacks", "debit", ("sweet corn soup", "knorr corn soup")),
    # Snacks, chips, biscuits, chocolates
    CatalogItem("Lay's Classic Salted Chips", "Snacks", "debit", ("lays", "lay's", "lays chips", "lays classic")),
    CatalogItem("Lay's Magic Masala Chips", "Snacks", "debit", ("lays magic masala", "blue lays", "magic masala")),
    CatalogItem("Kurkure Masala Munch", "Snacks", "debit", ("kurkure", "kurkurey", "kurkure masala")),
    CatalogItem("Balaji Tedhe Medhe", "Snacks", "debit", ("tedhe medhe", "tedha medha", "tedhe medhe chips")),
    CatalogItem("Haldiram's Bhujia", "Snacks", "debit", ("haldiram", "haldirams", "haldiram bhujia", "bhujia", "aloo bhujia")),
    CatalogItem("Parle-G Biscuits", "Snacks", "debit", ("parle g", "parleg", "parle-g", "parle biscuit")),
    CatalogItem("Britannia Good Day Biscuits", "Snacks", "debit", ("good day", "goodday", "britannia good day")),
    CatalogItem("Britannia Marie Gold", "Snacks", "debit", ("marie gold", "mariegold", "britannia marie")),
    CatalogItem("Oreo Biscuits", "Snacks", "debit", ("oreo", "oreos", "cadbury oreo")),
    CatalogItem("Cadbury Dairy Milk", "Snacks", "debit", ("dairy milk", "dairymilk", "cadbury", "cadbury dairy milk")),
    CatalogItem("Nestlé KitKat", "Snacks", "debit", ("kitkat", "kit kat", "nestle kitkat")),
    CatalogItem("Nestlé Munch", "Snacks", "debit", ("munch", "nestle munch")),
    CatalogItem("Act II Popcorn", "Snacks", "debit", ("act 2", "act ii", "act2 popcorn", "popcorn")),
    # Dairy, groceries, staples
    CatalogItem("Amul Taaza Toned Milk", "Groceries", "debit", ("amul milk", "amul taaza", "taaza milk")),
    CatalogItem("Amul Gold Full Cream Milk", "Groceries", "debit", ("amul gold", "full cream milk")),
    CatalogItem("Amul Butter", "Groceries", "debit", ("amul butter", "butter")),
    CatalogItem("Amul Malai Paneer", "Groceries", "debit", ("amul paneer", "paneer")),
    CatalogItem("Amul Masti Dahi", "Groceries", "debit", ("amul dahi", "amul curd", "masti dahi")),
    CatalogItem("Mother Dairy Milk", "Groceries", "debit", ("mother dairy", "mother dairy milk")),
    CatalogItem("Aashirvaad Shudh Chakki Atta", "Groceries", "debit", ("aashirvaad", "ashirvaad", "aashirvaad atta", "chakki atta")),
    CatalogItem("Fortune Sunflower Oil", "Groceries", "debit", ("fortune oil", "sunflower oil", "fortune")),
    CatalogItem("Tata Salt", "Groceries", "debit", ("tata salt", "salt")),
    CatalogItem("Tata Tea Gold", "Groceries", "debit", ("tata tea", "tata tea gold")),
    CatalogItem("Nescafé Classic Coffee", "Groceries", "debit", ("nescafe", "nescafé", "nescafe classic")),
    CatalogItem("Blinkit", "Groceries", "debit", ("blinkit", "blink it", "grofers")),
    CatalogItem("Zepto", "Groceries", "debit", ("zepto", "zepeto")),
    CatalogItem("Swiggy Instamart", "Groceries", "debit", ("instamart", "swiggy instamart")),
    CatalogItem("BigBasket", "Groceries", "debit", ("bigbasket", "big basket", "bb")),
    CatalogItem("DMart", "Groceries", "debit", ("dmart", "d mart", "d-mart")),
    CatalogItem("JioMart", "Groceries", "debit", ("jiomart", "jio mart")),
    # Refreshments & beverages
    CatalogItem("Bisleri Mineral Water", "Refreshments", "debit", ("bisleri", "bislerii", "bisleri water")),
    CatalogItem("Kinley Water", "Refreshments", "debit", ("kinley", "kinley water")),
    CatalogItem("Coca-Cola", "Refreshments", "debit", ("coke", "coca cola", "cocacola", "coca-cola")),
    CatalogItem("Pepsi", "Refreshments", "debit", ("pepsi", "pepsii")),
    CatalogItem("Sprite", "Refreshments", "debit", ("sprite",)),
    CatalogItem("Thums Up", "Refreshments", "debit", ("thums up", "thumbs up", "thumsup")),
    CatalogItem("Frooti", "Refreshments", "debit", ("frooti", "fruti")),
    CatalogItem("Maaza", "Refreshments", "debit", ("maaza", "maza")),
    CatalogItem("Sting Energy Drink", "Beverages", "debit", ("sting", "sting energy")),
    CatalogItem("Red Bull Energy Drink", "Beverages", "debit", ("redbull", "red bull")),
    CatalogItem("Amul Kool", "Beverages", "debit", ("amul kool", "amul cool")),
    CatalogItem("Paper Boat Aamras", "Beverages", "debit", ("paper boat", "paperboat", "aamras")),
    CatalogItem("Bournvita", "Beverages", "debit", ("bournvita", "bornvita")),
    # Food delivery, fast food, cafes
    CatalogItem("Zomato", "Food Delivery", "debit", ("zomato", "zometo", "zomoto", "zomatto")),
    CatalogItem("Swiggy", "Food Delivery", "debit", ("swiggy", "swigy", "swiggie", "swgy")),
    CatalogItem("EatSure", "Food Delivery", "debit", ("eatsure", "eat sure")),
    CatalogItem("Domino's Pizza", "Fast Food", "debit", ("dominos", "dominoes", "domino's", "dominoz")),
    CatalogItem("McDonald's", "Fast Food", "debit", ("mcdonalds", "mcdonald", "mcdonald's", "mcd")),
    CatalogItem("KFC", "Fast Food", "debit", ("kfc",)),
    CatalogItem("Burger King", "Fast Food", "debit", ("burger king", "bk")),
    CatalogItem("Subway", "Fast Food", "debit", ("subway",)),
    CatalogItem("Pizza Hut", "Fast Food", "debit", ("pizza hut", "pizzahut")),
    CatalogItem("Starbucks", "Food & Dining", "debit", ("starbucks", "starbuks", "sbux")),
    CatalogItem("Chaayos", "Food & Dining", "debit", ("chaayos", "chayos")),
    CatalogItem("Third Wave Coffee", "Food & Dining", "debit", ("third wave", "third wave coffee")),
    CatalogItem("Blue Tokai Coffee", "Food & Dining", "debit", ("blue tokai", "bluetokai")),
    # Personal care & household
    CatalogItem("Colgate Toothpaste", "Personal Care", "debit", ("colgate", "colgat", "toothpaste")),
    CatalogItem("Dettol Soap", "Personal Care", "debit", ("dettol", "detol", "dettol soap")),
    CatalogItem("Dove Soap", "Personal Care", "debit", ("dove", "dove soap")),
    CatalogItem("Surf Excel Detergent", "Groceries", "debit", ("surf excel", "surfexcel", "surf")),
    CatalogItem("Vim Dishwash Bar", "Groceries", "debit", ("vim", "vim bar", "vim gel")),
    # Transit & fuel
    CatalogItem("Uber Ride", "Transportation", "debit", ("uber", "uber ride", "uber auto", "uber cab")),
    CatalogItem("Ola Ride", "Transportation", "debit", ("ola", "ola cab", "ola auto")),
    CatalogItem("Rapido Ride", "Transportation", "debit", ("rapido", "rapido bike", "rapido auto")),
    CatalogItem("Metro Card Recharge", "Transportation", "debit", ("metro", "metro card", "dmrc", "delhi metro")),
    CatalogItem("IRCTC Train Ticket", "Transportation", "debit", ("irctc", "train ticket")),
    CatalogItem("RedBus Ticket", "Transportation", "debit", ("redbus", "red bus")),
    CatalogItem("FASTag Recharge", "Transportation", "debit", ("fastag", "fast tag")),
    CatalogItem("IndianOil Petrol", "Fuel", "debit", ("indianoil", "indian oil", "iocl")),
    CatalogItem("Bharat Petroleum Fuel", "Fuel", "debit", ("bpcl", "bharat petroleum")),
    CatalogItem("HPCL Petrol", "Fuel", "debit", ("hpcl", "hp petrol")),
    # Telecom, utilities, OTT
    CatalogItem("Jio Prepaid Recharge", "Utilities", "debit", ("jio", "jio recharge", "jio prepaid")),
    CatalogItem("Airtel Recharge", "Utilities", "debit", ("airtel", "airtel recharge", "airtel fiber")),
    CatalogItem("Vi Prepaid Recharge", "Utilities", "debit", ("vi recharge", "vodafone", "vodafone idea")),
    CatalogItem("BSNL Recharge", "Utilities", "debit", ("bsnl", "bsnl recharge")),
    CatalogItem("Electricity Bill", "Utilities", "debit", ("electricity", "electricity bill", "bijli", "light bill")),
    CatalogItem("Netflix Subscription", "Subscriptions", "debit", ("netflix", "netflx")),
    CatalogItem("Spotify Premium", "Subscriptions", "debit", ("spotify", "spotfy")),
    CatalogItem("Amazon Prime", "Subscriptions", "debit", ("amazon prime", "prime video")),
    CatalogItem("Disney+ Hotstar", "Subscriptions", "debit", ("hotstar", "jiohotstar", "disney hotstar")),
    CatalogItem("YouTube Premium", "Subscriptions", "debit", ("youtube premium", "yt premium")),
    CatalogItem("Google One Storage", "Subscriptions", "debit", ("google one",)),
    CatalogItem("Apple iCloud+", "Subscriptions", "debit", ("icloud", "apple icloud")),
    # Shopping & health
    CatalogItem("Amazon", "Shopping", "debit", ("amazon", "amazn", "amzn")),
    CatalogItem("Flipkart", "Shopping", "debit", ("flipkart", "flipcart", "flpkart")),
    CatalogItem("Myntra", "Shopping", "debit", ("myntra", "myntraa")),
    CatalogItem("Ajio", "Shopping", "debit", ("ajio",)),
    CatalogItem("Meesho", "Shopping", "debit", ("meesho", "mesho")),
    CatalogItem("Nykaa", "Shopping", "debit", ("nykaa", "nyka")),
    CatalogItem("Apollo Pharmacy", "Health", "debit", ("apollo", "apollo pharmacy")),
    CatalogItem("Tata 1mg", "Health", "debit", ("1mg", "tata 1mg")),
    CatalogItem("PharmEasy", "Health", "debit", ("pharmeasy", "pharm easy")),
    # Investments & income
    CatalogItem("Groww SIP", "Investments", "debit", ("groww", "groww sip")),
    CatalogItem("Zerodha Investment", "Investments", "debit", ("zerodha", "zeroda", "kite")),
    CatalogItem("Salary", "Income", "credit", ("salary", "salery", "salry")),
    CatalogItem("Cashback", "Income", "credit", ("cashback", "cash back")),
)

# Strip trailing/inline amounts, currencies, payment terms, filler words, and dates.
_NOISE_RE = re.compile(
    r"(?i)\b(?:"
    r"rs\.?|inr|rupees?|rupaye?|paid|pay|spent|spend|bought|buy|got|received|"
    r"for|via|through|with|from|to|at|in|on|of|the|by|today|yesterday|kal|aaj|"
    r"upi|gpay|google\s+pay|phonepe|phone\s+pe|paytm|bhim|cred|cash|cod|"
    r"credit\s+card|debit\s+card|card|net\s+banking|netbanking|neft|imps|rtgs|"
    r"hdfc|sbi|icici|axis|online|wallet"
    r")\b"
)
_SYMBOL_AMT_RE = re.compile(r"₹\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:x|\*|/)?\s*\d*\b")
_WS_RE = re.compile(r"\s+")
_INCOME_WORD_RE = re.compile(
    r"(?i)\b(?:" + "|".join(re.escape(w) for w in sorted(INCOME_WORDS, key=len, reverse=True)) + r")\b"
)


def extract_item_query(raw_text: str) -> str:
    """Extract the clean merchant/item phrase from a raw quick-add line."""
    text = (raw_text or "").strip()
    if not text:
        return ""
    cleaned = _SYMBOL_AMT_RE.sub(" ", text)
    cleaned = _NOISE_RE.sub(" ", cleaned)
    cleaned = re.sub(r"[,+;:!?()]+", " ", cleaned)
    cleaned = _WS_RE.sub(" ", cleaned).strip(" .-_")
    return cleaned.lower()


def has_income_hint(raw_text: str) -> bool:
    """True when the raw text explicitly looks like money-in/income/refund."""
    return bool(_INCOME_WORD_RE.search(raw_text or ""))


def _score_item(q: str, q_tokens: set[str], item: CatalogItem) -> float:
    best = 0.0
    name_low = item.name.lower()

    for alias in item.aliases:
        if q == alias:
            return 10.0
        if alias.startswith(q) and len(q) >= 2:
            best = max(best, 8.0 - (len(alias) - len(q)) * 0.03)
        elif q in alias and len(q) >= 3:
            best = max(best, 6.2)
        elif alias in q and len(alias) >= 3 and len(q_tokens) <= 3:
            best = max(best, 5.5)
        elif len(q) >= 4 and len(alias) >= 4:
            # Fast ratio check for common single-letter typos like "zometo" or "maggii".
            if q[0] == alias[0] and abs(len(q) - len(alias)) <= 2:
                ratio = difflib.SequenceMatcher(None, q, alias).ratio()
                if ratio >= 0.78:
                    best = max(best, 5.0 + ratio)

    if name_low.startswith(q) and len(q) >= 2:
        best = max(best, 7.6)
    elif q in name_low and len(q) >= 3:
        best = max(best, 5.8)

    if q_tokens:
        name_tokens = set(re.findall(r"[a-z0-9]+", name_low))
        overlap = q_tokens & name_tokens
        if overlap:
            best = max(best, (len(overlap) / len(q_tokens)) * 4.5 + len(overlap) * 0.4)

    return best


def suggest_items(query: str, limit: int = 6) -> list[dict[str, str]]:
    """Return instant local product/merchant suggestions for the dropdown."""
    q = extract_item_query(query) or (query or "").strip().lower()
    if len(q) < 2:
        return []
    q_tokens = set(re.findall(r"[a-z0-9]+", q))
    lim = max(1, min(int(limit), 12))

    scored: list[tuple[float, int, CatalogItem]] = []
    for item in CATALOG_ITEMS:
        score = _score_item(q, q_tokens, item)
        if score >= 3.2:
            scored.append((score, len(item.name), item))

    scored.sort(key=lambda row: (-row[0], row[1]))
    return [
        {
            "name": item.name,
            "category": item.category,
            "txn_type": item.txn_type,
            "source": "catalog",
        }
        for _, _, item in scored[:lim]
    ]


def match_catalog_entry(raw_text: str, draft: dict[str, Any]) -> dict[str, str] | None:
    """Return a high-confidence local catalog match, or None if ambiguous.

    Strictly refuses to override credit/refund entries with debit catalog items
    (for example ``"swiggy refund 350"`` must never be turned into a debit).
    """
    if has_income_hint(raw_text) or str(draft.get("txn_type") or "").lower() == "credit":
        # Only allow credit catalog items (Salary, Cashback) for credit drafts.
        allow_debit = False
    else:
        allow_debit = True

    q = extract_item_query(raw_text)
    if not q or len(q) < 2:
        q = str(draft.get("description") or "").strip().lower()
    if not q or len(q) < 2:
        return None

    # Only match exact alias or very close single-word/short-phrase typo so
    # complex descriptions like "Swiggy lunch biryani for team" aren't flattened.
    words = q.split()
    if len(words) > 4:
        return None

    best_item: CatalogItem | None = None
    best_score = 0.0
    for item in CATALOG_ITEMS:
        if not allow_debit and item.txn_type != "credit":
            continue
        for alias in item.aliases:
            if q == alias:
                best_item = item
                best_score = 10.0
                break
            if len(words) <= 2 and len(q) >= 4 and len(alias) >= 4:
                if q[0] == alias[0] and abs(len(q) - len(alias)) <= 2:
                    ratio = difflib.SequenceMatcher(None, q, alias).ratio()
                    if ratio >= 0.84 and ratio > best_score:
                        best_item = item
                        best_score = ratio
        if best_score >= 10.0:
            break

    if best_item is None:
        return None
    return {
        "description": best_item.name,
        "category": best_item.category,
        "txn_type": best_item.txn_type,
    }
