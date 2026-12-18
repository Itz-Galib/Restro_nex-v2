"""Demo data: Spice Garden · Gulshan (mirrors the prototype). Run:  python -m app.seed
Creates the tenant through the same provisioning service a real signup uses, then adds menu, staff, tables,
inventory, customers, offers and 30 days of settled sales so every dashboard has data."""
import random
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select, text

from app.core.db import SessionLocal
from app.core.security import hash_password, new_opaque_token, random_code, sha256
from app.core.utils import BDT, business_day, now_utc
from app.models import (
    Branch, Campaign, Customer, CustomerIdentity, DiningTable, Expense, ExpenseCategory, FloorArea, Ingredient,
    InventoryEntry, Invoice, InvoiceLine, InvoiceOrder, ItemVariant, LoyaltyEntry, MenuCategory, MenuItem, MenuItemTag,
    MenuTag, ModifierGroup, ModifierOption, Offer, Order, OrderItem, Payment, Purchase, PurchaseLine, RecipeLine,
    StaffArea, StaffUser, Station, Tenant, LoyaltyTier,
)
from app.services import loyalty, mailer
from app.services.inventory import recipe_costs
from app.services.pricing import calc_bill
from app.services.tenant_setup import provision

R = random.Random(20261130)
PASSWORD = "restonex123"

ING = {  # name: (unit, cost per kg/L/pc in paisa, opening stock, min)
    "Basmati rice": ("g", 14000, 60000, 10000), "Mutton": ("g", 110000, 22000, 6000), "Chicken": ("g", 32000, 30000, 8000),
    "Beef": ("g", 78000, 18000, 6000), "Prawn": ("g", 90000, 6000, 3000), "Potato": ("g", 4000, 20000, 5000),
    "Yogurt": ("ml", 18000, 14000, 4000), "Milk": ("ml", 10000, 22000, 6000), "Sugar": ("g", 13000, 15000, 3000),
    "Flour": ("g", 6500, 25000, 5000), "Soybean oil": ("ml", 18000, 30000, 8000), "Burger bun": ("pcs", 2500, 40, 30),
    "Mango pulp": ("ml", 30000, 8000, 2000), "Coffee": ("g", 180000, 1800, 500), "Lemon": ("pcs", 500, 80, 30),
    "Water bottle": ("pcs", 1500, 120, 48), "Chocolate": ("g", 90000, 2600, 1000), "Mixed vegetables": ("g", 8000, 10000, 3000),
}

SPICE = ("Spice level", "ঝাল", "single", True, 1, [("Regular", 0), ("Hot", 0), ("Extra hot", 0)])
SUGAR = ("Sugar", "চিনি", "single", True, 1, [("Normal", 0), ("Less sugar", 0), ("No sugar", 0)])

MENU = [
    # en, bn, category, station, prep, price, emoji, tags, desc, desc_bn, allergens, variants, groups, recipe
    ("Kacchi Biryani", "কাচ্চি বিরিয়ানি", "Rice & Curry", "HOT", 12, 45000, "🍛", ["popular", "halal"],
     "Slow-cooked dum biryani with tender mutton, aromatic basmati, potato and saffron. Served with salad.",
     "মাটন, বাসমতি চাল, আলু ও জাফরান দিয়ে দমে রান্না।", "Dairy", [("Regular", 45000), ("Family (serves 3)", 125000)],
     [("Add-ons", "অ্যাড-অন", "multi", False, 4, [("Extra mutton piece", 15000), ("Jali kabab", 8000), ("Boiled egg", 3000), ("Extra salad", 4000)])],
     {"Basmati rice": 180, "Mutton": 150, "Potato": 60, "Yogurt": 30, "Soybean oil": 25}),
    ("Beef Tehari", "বিফ তেহারি", "Rice & Curry", "HOT", 10, 32000, "🍚", ["halal"],
     "Old Dhaka style beef tehari with mustard oil and green chilli.", "সরিষার তেল ও কাঁচা মরিচে পুরান ঢাকার তেহারি।", None,
     [("Regular", 32000), ("Large", 42000)],
     [("Add-ons", "অ্যাড-অন", "multi", False, 3, [("Extra beef", 12000), ("Boiled egg", 3000), ("Borhani (glass)", 9000)])],
     {"Basmati rice": 170, "Beef": 120, "Soybean oil": 20}),
    ("Prawn Malai Curry", "চিংড়ি মালাই কারি", "Rice & Curry", "HOT", 15, 52000, "🍤", ["new"],
     "Golda prawn in a rich coconut-milk malai gravy. Best with plain rice.", "নারকেল দুধের মালাই গ্রেভিতে গলদা চিংড়ি।",
     "Shellfish, dairy", [], [("Serve with", "সাথে", "single", False, 1, [("Plain rice", 5000), ("Butter naan", 5000)])],
     {"Prawn": 160, "Milk": 80, "Soybean oil": 20}),
    ("Mixed Vegetable", "মিক্সড ভেজিটেবল", "Rice & Curry", "HOT", 8, 18000, "🥗", ["veg"],
     "Seasonal vegetables stir-cooked with cumin and fresh coriander.", "মৌসুমি সবজি, জিরা ও ধনেপাতা।", None, [], [],
     {"Mixed vegetables": 200, "Soybean oil": 15}),
    ("Plain Rice", "সাদা ভাত", "Rice & Curry", "HOT", 3, 6000, "🍚", ["veg"], "Steamed premium rice.", "ভাপে রান্না সাদা ভাত।",
     None, [], [], {"Basmati rice": 150}),
    ("Chicken Tikka", "চিকেন টিক্কা", "Grill", "GRILL", 14, 38000, "🍢", ["popular", "spicy", "halal"],
     "Charcoal-grilled chicken thigh marinated overnight in yogurt and tikka spices.", "দই ও মশলায় মেরিনেট করা কয়লায় গ্রিল করা চিকেন।",
     "Dairy", [("Half (4 pcs)", 38000), ("Full (8 pcs)", 68000)],
     [SPICE, ("Dips", "ডিপ", "multi", False, 2, [("Mint chutney", 0), ("Garlic mayo", 3000), ("Tamarind", 0)])],
     {"Chicken": 220, "Yogurt": 40, "Soybean oil": 10}),
    ("Beef Seekh Kebab", "বিফ শিক কাবাব", "Grill", "GRILL", 14, 42000, "🍢", ["spicy", "halal"],
     "Hand-minced beef seekh with ginger, garlic and garam masala.", "আদা, রসুন ও গরম মশলায় বিফ শিক।", None, [], [SPICE],
     {"Beef": 200, "Soybean oil": 10}),
    ("Chicken Burger", "চিকেন বার্গার", "Grill", "GRILL", 9, 32000, "🍔", ["popular"],
     "Crispy fried chicken fillet, lettuce, house sauce in a toasted brioche bun.", "ক্রিস্পি চিকেন, লেটুস ও হাউস সস।",
     "Gluten, egg, dairy", [],
     [SPICE, ("Extras", "এক্সট্রা", "multi", False, 3, [("Extra cheese", 4000), ("Fried egg", 3000), ("Jalapeño", 2500)]),
      ("Make it a meal", "মিল", "single", False, 1, [("Fries + soft drink", 12000), ("Fries + cold coffee", 18000)])],
     {"Chicken": 120, "Burger bun": 1, "Soybean oil": 15}),
    ("Butter Naan", "বাটার নান", "Grill", "GRILL", 5, 6000, "🫓", ["veg"], "Tandoor naan brushed with butter.",
     "মাখন মাখানো তন্দুর নান।", "Gluten, dairy", [], [("Style", "ধরন", "single", True, 1, [("Butter", 0), ("Garlic", 2000), ("Cheese", 5000)])],
     {"Flour": 90, "Soybean oil": 5}),
    ("Borhani", "বোরহানি", "Drinks", "BEV", 2, 12000, "🥛", ["popular", "veg"],
     "Spiced yogurt drink with mint and black salt — made for biryani.", "পুদিনা ও বিট লবণে মশলাদার দই।", "Dairy", [], [],
     {"Yogurt": 200, "Sugar": 15}),
    ("Lemon Mint", "লেমন মিন্ট", "Drinks", "BEV", 3, 15000, "🍋", ["veg"], "Fresh lemon, mint and crushed ice.",
     "লেবু, পুদিনা ও বরফ।", None, [], [SUGAR], {"Lemon": 1, "Sugar": 20}),
    ("Cold Coffee", "কোল্ড কফি", "Drinks", "BEV", 4, 22000, "🧋", ["popular"], "Double-shot cold coffee blended with milk.",
     "দুধে ব্লেন্ড করা ডাবল শট কোল্ড কফি।", "Dairy", [("Regular", 22000), ("Large", 28000)],
     [SUGAR, ("Add-ons", "অ্যাড-অন", "multi", False, 2, [("Vanilla ice cream", 5000), ("Extra shot", 4000)])],
     {"Coffee": 15, "Milk": 200, "Sugar": 20}),
    ("Mango Lassi", "ম্যাঙ্গো লাচ্ছি", "Drinks", "BEV", 3, 18000, "🥭", ["veg"], "Thick mango lassi with Rajshahi mango pulp.",
     "রাজশাহীর আমে ঘন লাচ্ছি।", "Dairy", [], [SUGAR], {"Mango pulp": 120, "Yogurt": 120, "Sugar": 10}),
    ("Mineral Water", "মিনারেল ওয়াটার", "Drinks", None, 0, 3000, "💧", ["veg"], "500 ml sealed bottle.", "৫০০ মিলি বোতল।",
     None, [], [], {"Water bottle": 1}),
    ("Firni", "ফিরনি", "Dessert", "DESSERT", 2, 9000, "🍮", ["veg"], "Chilled rice-and-milk pudding with cardamom and pistachio.",
     "এলাচ ও পেস্তা দেওয়া ঠান্ডা ফিরনি।", "Dairy, nuts", [], [], {"Milk": 150, "Basmati rice": 20, "Sugar": 25}),
    ("Chocolate Brownie", "চকলেট ব্রাউনি", "Dessert", "DESSERT", 4, 20000, "🍫", ["new"], "Warm fudgy brownie with dark chocolate.",
     "ডার্ক চকলেটের গরম ব্রাউনি।", "Gluten, egg, dairy", [],
     [("Add-ons", "অ্যাড-অন", "multi", False, 2, [("Vanilla ice cream", 6000), ("Chocolate sauce", 2000)])],
     {"Chocolate": 60, "Flour": 40, "Sugar": 30}),
]

STAFF = [  # name, email-prefix, role, area
    ("Nasrin Akter", "manager", "manager", None), ("Tanvir Hasan", "cashier", "cashier", None),
    ("Rahim Uddin", "rahim", "waiter", "AC hall"), ("Karim Mia", "karim", "waiter", "AC hall"),
    ("Sumi Begum", "sumi", "waiter", "Rooftop"), ("Chef Jamal", "chef", "chef", None), ("Mitu Rahman", "host", "host", None),
    ("Shafiq Islam", "store", "store", None), ("Rumana Khatun", "accountant", "accountant", None),
]

CUSTOMERS = [
    ("Ayesha Rahman", "EMAIL", "ayesha.rahman@example.com", True), ("Imran Hossain", "WHATSAPP", "01819876543", False),
    ("Sadia Islam", "EMAIL", "sadia.islam@example.com", True), ("Tahmid Chowdhury", "WHATSAPP", "01611998877", False),
    ("Nusrat Jahan", "EMAIL", "nusrat.jahan@example.com", True), ("Rafiq Ahmed", "WHATSAPP", "01712345678", True),
    ("Farzana Haque", "EMAIL", "farzana.haque@example.com", True), ("Mahmud Hasan", "EMAIL", "mahmud.hasan@example.com", True),
    ("Tania Akter", "WHATSAPP", "01922334455", True), ("Zahid Karim", "EMAIL", "zahid.karim@example.com", False),
    ("Shirin Sultana", "EMAIL", "shirin.sultana@example.com", True), ("Arif Billah", "WHATSAPP", "01555667788", True),
    ("Mehnaz Kabir", "EMAIL", "mehnaz.kabir@example.com", True), ("Sabbir Rahman", "WHATSAPP", "01311223344", True),
    ("Lamia Chowdhury", "EMAIL", "lamia.c@example.com", True), ("Rakib Hasan", "EMAIL", "rakib.hasan@example.com", True),
    ("Jannatul Ferdous", "WHATSAPP", "01877665544", True), ("Hasibul Islam", "EMAIL", "hasibul.islam@example.com", False),
    ("Munira Begum", "EMAIL", "munira.begum@example.com", True), ("Towhid Alam", "WHATSAPP", "01799887766", True),
]


def utc_at(d: date, hour: int, minute: int) -> datetime:
    return datetime(d.year, d.month, d.day, hour, minute, tzinfo=BDT).astimezone(timezone.utc)


def seed() -> None:
    db = SessionLocal()
    if db.scalar(select(Tenant.id).where(Tenant.slug == "spice-garden")):
        print("Demo tenant already exists — nothing to do. (Use --reset to rebuild the database.)")
        return
    tenant, branch, owner, roles = provision(
        db, restaurant="Spice Garden", branch_name="Spice Garden · Gulshan", branch_code="GUL", owner_name="Farhana Ahmed",
        owner_email="owner@spicegarden.com.bd", owner_password=PASSWORD, owner_pin="1234", phone="01711-000111",
        address="House 12, Road 45, Gulshan-2, Dhaka 1212")
    tenant.bin_no, tenant.legal_name = "000987654-0101", "Spice Garden Restaurant Ltd."
    branch.task_ack_seconds = 60
    db.flush()

    # floor
    hall = db.scalars(select(FloorArea).where(FloorArea.branch_id == branch.id)).first()
    hall.name = "AC hall"
    roof = FloorArea(tenant_id=tenant.id, branch_id=branch.id, name="Rooftop", sort=1)
    db.add(roof)
    db.flush()
    areas = {"AC hall": hall, "Rooftop": roof}
    tables = []
    for i in range(1, 13):
        t = DiningTable(tenant_id=tenant.id, branch_id=branch.id, area_id=(hall if i <= 8 else roof).id, code=f"T{i}",
                        capacity=6 if i % 3 == 0 else (4 if i % 2 else 2), qr_token=new_opaque_token(12), sort=i)
        db.add(t)
        tables.append(t)

    # staff
    staff = {"owner": [owner]}
    for name, prefix, role, area in STAFF:
        u = StaffUser(tenant_id=tenant.id, full_name=name, email=f"{prefix}@spicegarden.com.bd", phone=None,
                      password_hash=hash_password(PASSWORD), pin_hash=hash_password("1234") if role == "manager" else None,
                      role_id=roles[role].id, branch_id=branch.id)
        db.add(u)
        db.flush()
        if area:
            db.add(StaffArea(user_id=u.id, area_id=areas[area].id))
        staff.setdefault(role, []).append(u)

    # inventory
    ings = {}
    for name, (unit, cost, _stock, mn) in ING.items():
        ing = Ingredient(tenant_id=tenant.id, name=name, unit=unit, unit_cost_paisa=cost, min_stock=Decimal(mn))
        db.add(ing)
        ings[name] = ing
    db.flush()
    suppliers = {}
    from app.models import Supplier
    for name, phone, bin_no in [("Karwan Bazar Meat House", "01711-223344", "000123456-0101"),
                                ("Shapla Rice Traders", "01819-556677", "000234567-0202"),
                                ("Fresh Dairy Ltd", "01922-889900", "000345678-0303"),
                                ("Bengal Beverages", "01611-112233", None)]:
        s = Supplier(tenant_id=tenant.id, name=name, phone=phone, bin_no=bin_no)
        db.add(s)
        suppliers[name] = s
    db.flush()
    supplier_of = {"Mutton": "Karwan Bazar Meat House", "Chicken": "Karwan Bazar Meat House", "Beef": "Karwan Bazar Meat House",
                   "Basmati rice": "Shapla Rice Traders", "Flour": "Shapla Rice Traders", "Sugar": "Shapla Rice Traders",
                   "Milk": "Fresh Dairy Ltd", "Yogurt": "Fresh Dairy Ltd"}
    groups: dict[str, list] = {}
    for name in ING:
        groups.setdefault(supplier_of.get(name, "Bengal Beverages"), []).append(name)
    for sname, names in groups.items():
        p = Purchase(tenant_id=tenant.id, branch_id=branch.id, supplier_id=suppliers[sname].id, total_paisa=0,
                     is_paid=sname != "Karwan Bazar Meat House", note="Opening stock", created_by=staff["store"][0].id,
                     purchased_at=now_utc() - timedelta(days=2))
        db.add(p)
        db.flush()
        total = 0
        for n in names:
            unit, cost, stock, _ = ING[n]
            lt = int(Decimal(stock) * cost / (1 if unit == "pcs" else 1000))
            db.add(PurchaseLine(purchase_id=p.id, ingredient_id=ings[n].id, qty=Decimal(stock), unit_cost_paisa=cost, line_total_paisa=lt))
            db.add(InventoryEntry(tenant_id=tenant.id, branch_id=branch.id, ingredient_id=ings[n].id, kind="RECEIPT",
                                  qty_delta=Decimal(stock), unit_cost_paisa=cost, source_type="purchase", source_id=p.id,
                                  reason=f"Opening stock from {sname}", actor_id=staff["store"][0].id,
                                  occurred_at=now_utc() - timedelta(days=2)))
            total += lt
        p.total_paisa = total

    # menu
    cats = {c.name_en: c for c in db.scalars(select(MenuCategory).where(MenuCategory.tenant_id == tenant.id)).all()}
    stations = {s.code: s for s in db.scalars(select(Station).where(Station.branch_id == branch.id)).all()}
    tags = {t.key: t for t in db.scalars(select(MenuTag).where(MenuTag.tenant_id == tenant.id)).all()}
    items = []
    for sort, (en, bn, cat, st, prep, price, emoji, tg, desc, dbn, alg, variants, grps, recipe) in enumerate(MENU):
        m = MenuItem(tenant_id=tenant.id, category_id=cats[cat].id, station_id=stations[st].id if st else None, name_en=en,
                     name_bn=bn, description_en=desc, description_bn=dbn, emoji=emoji, allergens=alg, base_price_paisa=price,
                     prep_minutes=prep, sort=sort)
        db.add(m)
        db.flush()
        vs = []
        for i, (vn, vp) in enumerate(variants):
            v = ItemVariant(item_id=m.id, name=vn, price_paisa=vp, sort=i)
            db.add(v)
            vs.append(v)
        for gi, (gn, gbn, sel, req, mx, opts) in enumerate(grps):
            g = ModifierGroup(item_id=m.id, name_en=gn, name_bn=gbn, selection=sel, is_required=req, max_select=mx, sort=gi)
            db.add(g)
            db.flush()
            for oi, (on, op) in enumerate(opts):
                db.add(ModifierOption(group_id=g.id, name=on, price_delta_paisa=op, sort=oi))
        for k in tg:
            db.add(MenuItemTag(item_id=m.id, tag_id=tags[k].id))
        for ing_name, q in recipe.items():
            db.add(RecipeLine(menu_item_id=m.id, ingredient_id=ings[ing_name].id, qty=Decimal(q)))
        db.flush()
        items.append((m, vs))
    branch.menu_version = 31
    db.flush()
    from app.services.images import import_commons_photos
    print(f"Imported {import_commons_photos(db, tenant.id)} dish photos from Wikimedia Commons into the database")

    # customers with verified identities and cards
    customers = []
    for name, kind, value, mkt in CUSTOMERS:
        from app.core.utils import normalize_identity
        c = Customer(tenant_id=tenant.id, public_code=random_code(8), full_name=name, marketing_opt_in=mkt,
                     created_at=now_utc() - timedelta(days=R.randint(35, 300)))
        db.add(c)
        db.flush()
        db.add(CustomerIdentity(tenant_id=tenant.id, customer_id=c.id, kind=kind, value_normalized=normalize_identity(kind, value),
                                verified_at=c.created_at))
        loyalty.get_account(db, tenant.id, c.id)
        customers.append(c)
    db.flush()

    # offers
    gold = db.scalars(select(LoyaltyTier).where(LoyaltyTier.tenant_id == tenant.id, LoyaltyTier.name == "Gold")).first()
    for o in [
        Offer(tenant_id=tenant.id, title="৳100 off for 100 points", description="Use 100 points to get ৳100 off any bill.",
              kind="POINTS_REWARD", flat_off_paisa=10000, points_cost=100, min_order_paisa=50000),
        Offer(tenant_id=tenant.id, title="Free Firni dessert (60 points)", description="Swap 60 points for a Firni with your meal.",
              kind="POINTS_REWARD", flat_off_paisa=9000, points_cost=60, min_order_paisa=30000),
        Offer(tenant_id=tenant.id, title="Gold members: 10% off", description="Gold & Platinum card holders save 10% (max ৳300).",
              kind="PERCENT_OFF", percent_off=10, max_discount_paisa=30000, min_tier_id=gold.id),
        Offer(tenant_id=tenant.id, title="Weekend family feast 15% off", description="Orders above ৳2,500 on Friday & Saturday.",
              kind="PERCENT_OFF", percent_off=15, max_discount_paisa=50000, min_order_paisa=250000, max_uses_per_customer=4),
    ]:
        db.add(o)

    # expenses (this month + last month)
    ecats = {c.name: c for c in db.scalars(select(ExpenseCategory).where(ExpenseCategory.tenant_id == tenant.id)).all()}
    today = business_day()
    for month_offset in (1, 0):
        first = (today.replace(day=1) - timedelta(days=1)).replace(day=1) if month_offset else today.replace(day=1)
        for i, (head, desc, amt, src) in enumerate([
            ("Rent", "Gulshan premises rent", 18000000, "Bank"), ("Salary", "Staff salaries", 32000000, "Bank"),
            ("Electricity", "DESCO bill", 4250000, "Bank"), ("Gas", "LPG cylinders (12)", 1800000, "Cash"),
            ("Internet", "ISP + 4G backup", 300000, "bKash"), ("Marketing", "Facebook boost", 2500000, "Card"),
            ("Bazar", "Spices & vegetables (misc)", 850000, "Cash"), ("Repairs", "Exhaust fan repair", 1200000, "Cash")]):
            d = min(first + timedelta(days=i * 3), today)
            db.add(Expense(tenant_id=tenant.id, branch_id=branch.id, category_id=ecats[head].id, description=desc, amount_paisa=amt,
                           paid_from=src, expense_date=d, status="APPROVED", submitted_by=staff["accountant"][0].id,
                           approved_by=owner.id))
    db.add(Expense(tenant_id=tenant.id, branch_id=branch.id, category_id=ecats["Repairs"].id, description="Fridge compressor",
                   amount_paisa=1450000, paid_from="Cash", expense_date=today, status="SUBMITTED",
                   submitted_by=staff["manager"][0].id))
    db.commit()
    print("Base data ready. Generating 30 days of sales history…")
    history(db, tenant, branch, items, customers, staff, tables)
    live_service(db, tenant.id)
    sample_campaign(db, tenant.id, owner.id)
    print_credentials(db, tenant.id)


def history(db, tenant, branch, items, customers, staff, tables, days: int = 30, start_back: int | None = None) -> None:
    costs = recipe_costs(db, tenant.id)
    weights = [9, 5, 3, 2, 3, 7, 3, 6, 6, 8, 3, 6, 3, 4, 3, 3]
    methods = ["CASH"] * 5 + ["BKASH"] * 2 + ["BANGLA_QR"] * 2 + ["CARD", "NAGAD"]
    prev_hash = branch.last_invoice_hash or "0" * 16
    seq = branch.invoice_seq or 0
    today = business_day()
    cashier = staff["cashier"][0]
    accounts = {c.id: loyalty.get_account(db, tenant.id, c.id) for c in customers}
    for back in range(start_back if start_back is not None else days, 0, -1):
        p_orders, p_items, p_invoices, p_rest = [], [], [], []  # insert in FK dependency order
        d = today - timedelta(days=back)
        weekend = d.weekday() in (4, 5)  # Friday, Saturday
        n = int(R.gauss(44 if weekend else 31, 4))
        stamps = sorted(utc_at(d, h, R.randint(0, 59)) for h in R.choices(
            range(11, 24), weights=[2, 7, 11, 9, 5, 4, 5, 8, 13, 16, 12, 6, 2], k=n))
        db.execute(text("INSERT INTO order_counters (branch_id, order_day, last_seq) VALUES (:b, :d, :n)"),
                   {"b": branch.id, "d": d, "n": n})
        for k, ts in enumerate(stamps, start=1):
            channel = R.choices(["POS", "QR", "TAKEAWAY", "DELIVERY"], weights=[45, 30, 17, 8])[0]
            cust = R.choice(customers) if R.random() < 0.34 else None
            order = Order(id=uuid.uuid4(), tenant_id=tenant.id, branch_id=branch.id, public_no=f"{branch.code}-{d.strftime('%m%d')}-{k:04d}",
                          order_day=d, channel=channel, status="CLOSED", idempotency_key=f"seed-{uuid.uuid4()}",
                          menu_version=branch.menu_version, is_paid=True, created_at=ts, customer_id=cust.id if cust else None,
                          external_ref=f"FP-{R.randint(80000, 99999)}" if channel == "DELIVERY" else None)
            p_orders.append(order)
            lines, sub = [], 0
            for _ in range(R.randint(1, 4)):
                m, vs = R.choices(items, weights=weights)[0]
                v = R.choice(vs) if vs and R.random() < 0.3 else (vs[0] if vs else None)
                unit = v.price_paisa if v else m.base_price_paisa
                qty = R.choices([1, 2, 3], weights=[6, 3, 1])[0]
                oi = OrderItem(id=uuid.uuid4(), tenant_id=tenant.id, order_id=order.id, menu_item_id=m.id, variant_id=v.id if v else None,
                               station_id=m.station_id, item_name=m.name_en, item_name_bn=m.name_bn,
                               variant_name=v.name if v and len(vs) > 1 else None, unit_price_paisa=unit, qty=qty,
                               status="SERVED", placed_at=ts, started_at=ts + timedelta(minutes=2),
                               ready_at=ts + timedelta(minutes=m.prep_minutes + R.randint(0, 6)),
                               served_at=ts + timedelta(minutes=m.prep_minutes + R.randint(3, 10)),
                               due_at=ts + timedelta(minutes=m.prep_minutes + 2))
                lines.append(oi)
                sub += unit * qty
            order.subtotal_paisa = sub
            p_items += lines
            disc = (sub * 10 // 100) if (cust and R.random() < 0.12) else 0
            bill = calc_bill(sub, disc, branch.service_charge_bp, branch.vat_rate_bp)
            seq += 1
            serial = f"{branch.code}-{seq:06d}"
            digest = sha256(f"{prev_hash}|{serial}|{bill['total']}|{tenant.id}")[:16]
            paid_at = ts + timedelta(minutes=R.randint(25, 70))
            inv = Invoice(id=uuid.uuid4(), tenant_id=tenant.id, branch_id=branch.id, serial=serial, customer_id=cust.id if cust else None,
                          channel={"POS": "DINE_IN", "QR": "DINE_IN"}.get(channel, channel),
                          table_label=R.choice(tables).code if channel in ("POS", "QR") else None,
                          subtotal_paisa=sub, discount_paisa=bill["discount"], service_charge_paisa=bill["service_charge"],
                          vat_paisa=bill["vat"], rounding_paisa=bill["rounding"], total_paisa=bill["total"],
                          cogs_paisa=sum(costs.get(l.menu_item_id, 0) * l.qty for l in lines), vat_rate_bp=bill["vat_rate_bp"],
                          service_charge_bp=bill["service_charge_bp"], hash=digest, prev_hash=prev_hash,
                          finalized_by=cashier.id, finalized_at=paid_at)
            prev_hash = digest
            p_invoices.append(inv)
            p_rest.append(InvoiceOrder(invoice_id=inv.id, order_id=order.id))
            for l in lines:
                p_rest.append(InvoiceLine(invoice_id=inv.id, order_item_id=l.id, menu_item_id=l.menu_item_id,
                                   description=l.item_name + (f" ({l.variant_name})" if l.variant_name else ""), qty=l.qty,
                                   unit_price_paisa=l.unit_price_paisa, line_total_paisa=l.unit_price_paisa * l.qty))
            method = "AGGREGATOR" if channel == "DELIVERY" else R.choice(methods)
            tendered = (-(-bill["total"] // 50000) * 50000) if method == "CASH" else None
            p_rest.append(Payment(tenant_id=tenant.id, invoice_id=inv.id, method=method, amount_paisa=bill["total"],
                           tendered_paisa=tendered, change_paisa=(tendered - bill["total"]) if tendered else 0,
                           reference=None if method in ("CASH", "AGGREGATOR") else f"TRX{R.randint(10**7, 10**8 - 1)}",
                           received_by=cashier.id, created_at=paid_at))
            if cust:
                acct = accounts[cust.id]
                pts = (sub - bill["discount"]) // 10000
                if pts:
                    p_rest.append(LoyaltyEntry(tenant_id=tenant.id, account_id=acct.id, kind="EARN", points=pts, invoice_id=inv.id,
                                        source_key=f"earn:{inv.id}", note=f"Invoice {serial}", created_at=paid_at))
                cust.last_visit_at = paid_at
        for phase in (p_orders, p_items, p_invoices, p_rest):
            db.add_all(phase)
            db.flush()
        # persist the chain state so an interrupted run can resume from the next day
        branch.invoice_seq, branch.last_invoice_hash = seq, prev_hash
        db.commit()
        sys.stdout.write(".")
        sys.stdout.flush()
    branch = db.get(Branch, branch.id)
    branch.invoice_seq, branch.last_invoice_hash = seq, prev_hash
    for c in customers:
        loyalty.refresh_tier(db, loyalty.get_account(db, tenant.id, c.id))
    db.commit()
    print(f"\n{seq} invoices created.")


def live_service(db, tenant_id) -> None:
    """A few open tables right now so the KDS, waiter app and floor plan have live work."""
    from app.services import orders as osvc
    from app.models import TableSession
    branch = db.scalars(select(Branch).where(Branch.tenant_id == tenant_id)).first()
    items = {m.name_en: m for m in db.scalars(select(MenuItem).where(MenuItem.tenant_id == tenant_id)).all()}

    def opts(item_name, *names):
        m = items[item_name]
        gids = db.scalars(select(ModifierGroup.id).where(ModifierGroup.item_id == m.id)).all()
        return [str(o.id) for o in db.scalars(select(ModifierOption).where(ModifierOption.group_id.in_(gids))).all() if o.name in names]

    tables = {t.code: t for t in db.scalars(select(DiningTable).where(DiningTable.branch_id == branch.id)).all()}
    plans = {
        "T2": [("Kacchi Biryani", 2, ()), ("Borhani", 2, ())],
        "T5": [("Chicken Tikka", 1, ("Hot",)), ("Butter Naan", 3, ("Butter",)), ("Lemon Mint", 2, ("Less sugar",))],
        "T9": [("Chicken Burger", 2, ("Regular",)), ("Cold Coffee", 2, ("Normal",)), ("Mineral Water", 1, ())],
    }
    for code, lines in plans.items():
        t = tables[code]
        ts = TableSession(tenant_id=tenant_id, branch_id=branch.id, table_id=t.id, guests=R.randint(2, 4), state="SEATED")
        db.add(ts)
        db.flush()
        payload = [{"menu_item_id": str(items[n].id), "qty": q, "option_ids": opts(n, *o)} for n, q, o in lines]
        order, _ = osvc.place_order(db, tenant_id=tenant_id, branch=branch, channel="QR" if code == "T9" else "POS",
                                    lines=payload, idempotency_key=f"seed-live-{code}", table_session=ts)
        db.flush()
        its = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
        if code == "T2":  # drinks ready (runner task), biryani cooking
            for i in its:
                osvc.transition_item(db, order, i, "PREPARING")
                if i.item_name == "Borhani":
                    osvc.transition_item(db, order, i, "READY")
        if code == "T5":
            for i in its:
                if i.item_name == "Lemon Mint":
                    osvc.transition_item(db, order, i, "READY")
                    osvc.transition_item(db, order, i, "SERVED")
    osvc.place_order(db, tenant_id=tenant_id, branch=branch, channel="TAKEAWAY",
                     lines=[{"menu_item_id": str(items["Beef Tehari"].id), "qty": 1}], idempotency_key="seed-live-take",
                     guest_label="Mr. Hasan")
    db.commit()


def sample_campaign(db, tenant_id, owner_id) -> None:
    c = Campaign(tenant_id=tenant_id, name="Winter menu launch", subject="New winter specials at {{restaurant}}",
                 body_html="<p>Hi {{name}},</p><p>Our winter menu is here — try the new <b>Prawn Malai Curry</b> and the warm "
                           "<b>Chocolate Brownie</b>. You have <b>{{balance}} points</b> on card {{card}}.</p>",
                 audience="ALL_OPTED_IN", created_by=owner_id, created_at=now_utc() - timedelta(days=6))
    db.add(c)
    db.flush()
    mailer.send_campaign(db, c)
    c.sent_at = now_utc() - timedelta(days=6)
    mailer.deliver_pending(db, limit=200)
    db.commit()


def print_credentials(db, tenant_id) -> None:
    t3 = db.scalars(select(DiningTable).where(DiningTable.tenant_id == tenant_id, DiningTable.code == "T3")).first()
    print("\nDemo ready — sign in at the frontend with any of these (password: restonex123):")
    for e in ["owner", "manager", "cashier", "rahim", "chef", "host", "store", "accountant"]:
        print(f"  {e}@spicegarden.com.bd")
    print("Manager approval PIN: 1234")
    print(f"Guest QR for table T3: /m/{t3.qr_token}")


def reset() -> None:
    from alembic import command
    from alembic.config import Config
    from pathlib import Path
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


if __name__ == "__main__":
    if "--reset" in sys.argv:
        reset()
    seed()
