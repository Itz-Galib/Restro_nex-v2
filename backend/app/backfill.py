"""Backfill a full year of demo sales history.

The demo tenant is seeded with 30 days of settled sales. This script replaces only the
*sales and finance history* (orders, invoices, payments, loyalty EARN/REDEEM, table/guest
sessions, order counters, expenses) so every chart — 14-day trend, 30/90-day, monthly and
custom date ranges — has a complete 12 months to plot.

Configuration is left untouched: menu, staff, tables, customers, offers, campaigns and
loyalty cards all stay as they are.

Run from `backend/`:
    python -m app.backfill          # 365 days
    python -m app.backfill 180      # a custom number of days (max 366 for the report cap)
"""
import random
import sys
import time
from datetime import timedelta

from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError

from app.core.db import SessionLocal
from app.core.utils import business_day
from app import seed
from app.models import (
    Branch, Customer, DiningTable, Expense, ExpenseCategory, Invoice, MenuItem, ItemVariant, Order, Role, StaffUser, Tenant,
)

# Reuse the seed generator with a fresh, deterministic RNG so the year is reproducible.
R = random.Random(20261218)


# Ledgers guarded by the `restonex_append_only` trigger (see alembic a1b2c3d4e5f6). These must be
# temporarily unlocked for a maintenance rebuild; they are re-armed before the transaction commits.
APPEND_ONLY = ("invoice_adjustments", "invoice_lines", "payments", "loyalty_entries", "order_events", "task_events")


def _toggle_ledgers(db, enable: bool) -> None:
    for t in APPEND_ONLY:
        db.execute(text(f"ALTER TABLE {t} {'ENABLE' if enable else 'DISABLE'} TRIGGER trg_{t}_append_only"))


def clear_history(db, tenant, branch) -> None:
    b = branch.id
    t = tenant.id
    _toggle_ledgers(db, enable=False)
    try:
        # children of invoices first (FK), then invoices, then orders/sessions, then counters.
        for stmt in (
            "DELETE FROM invoice_adjustments WHERE invoice_id IN (SELECT id FROM invoices WHERE branch_id=:b)",
            "DELETE FROM invoice_lines WHERE invoice_id IN (SELECT id FROM invoices WHERE branch_id=:b)",
            "DELETE FROM invoice_orders WHERE invoice_id IN (SELECT id FROM invoices WHERE branch_id=:b)",
            "DELETE FROM payments WHERE invoice_id IN (SELECT id FROM invoices WHERE branch_id=:b)",
            "DELETE FROM offer_redemptions WHERE invoice_id IN (SELECT id FROM invoices WHERE branch_id=:b)",
            "DELETE FROM loyalty_entries WHERE tenant_id=:t AND invoice_id IS NOT NULL",
            "DELETE FROM invoices WHERE branch_id=:b",
            "DELETE FROM task_events WHERE task_id IN (SELECT id FROM service_tasks WHERE branch_id=:b)",
            "DELETE FROM service_task_items WHERE task_id IN (SELECT id FROM service_tasks WHERE branch_id=:b)"
            "   OR order_item_id IN (SELECT id FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE branch_id=:b))",
            "DELETE FROM order_item_modifiers WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE branch_id=:b))",
            "DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE branch_id=:b)",
            "DELETE FROM service_tasks WHERE branch_id=:b",
            "DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE branch_id=:b)",
            "DELETE FROM orders WHERE branch_id=:b",
            "DELETE FROM reservations WHERE branch_id=:b",
            "DELETE FROM otp_challenges WHERE guest_session_id IN (SELECT id FROM guest_sessions WHERE branch_id=:b)",
            "DELETE FROM guest_sessions WHERE branch_id=:b",
            "DELETE FROM table_sessions WHERE branch_id=:b",
            "DELETE FROM order_counters WHERE branch_id=:b",
            "DELETE FROM expenses WHERE branch_id=:b",
        ):
            db.execute(text(stmt), {"b": b, "t": t})
        branch.invoice_seq = 0
        branch.last_invoice_hash = "0" * 16
        db.flush()
    except BaseException:
        db.rollback()  # also rolls back the DISABLE TRIGGER, so the ledgers stay guarded
        raise
    _toggle_ledgers(db, enable=True)


def expenses_year(db, tenant, branch, accountant, owner) -> None:
    """12 months of approved expenses (rent, salary, utilities, …) for a meaningful P&L."""
    cats = {c.name: c for c in db.scalars(select(ExpenseCategory).where(ExpenseCategory.tenant_id == tenant.id)).all()}
    today = business_day()
    heads = [
        ("Rent", "Gulshan premises rent", 18000000, "Bank"), ("Salary", "Staff salaries", 32000000, "Bank"),
        ("Electricity", "DESCO bill", 4250000, "Bank"), ("Gas", "LPG cylinders (12)", 1800000, "Cash"),
        ("Internet", "ISP + 4G backup", 300000, "bKash"), ("Marketing", "Facebook boost", 2500000, "Card"),
        ("Bazar", "Spices & vegetables (misc)", 850000, "Cash"), ("Repairs", "Exhaust fan repair", 1200000, "Cash"),
    ]
    for month_offset in range(11, -1, -1):  # oldest first so expense dates ascend
        if month_offset == 0:
            first = today.replace(day=1)
        else:
            d = today.replace(day=1) - timedelta(days=month_offset * 28)
            first = d.replace(day=1)
        for i, (head, desc, amt, src) in enumerate(heads):
            cat = cats.get(head)
            if cat is None:
                continue
            # mild seasonal variation so the year isn't flat
            amount = int(amt * R.uniform(0.94, 1.06))
            expense_date = first + timedelta(days=min(i * 3, 26))
            if expense_date > today:
                expense_date = today
            db.add(Expense(tenant_id=tenant.id, branch_id=branch.id, category_id=cat.id, description=desc,
                           amount_paisa=amount, paid_from=src, expense_date=expense_date, status="APPROVED",
                           submitted_by=accountant.id, approved_by=owner.id))


def _staff_for(db, tenant, branch, role_key):
    role_id = db.scalar(select(Role.id).where(Role.tenant_id == tenant.id, Role.key == role_key))
    user = db.scalars(select(StaffUser).where(StaffUser.branch_id == branch.id, StaffUser.is_active.is_(True),
                                              StaffUser.role_id == role_id)).first() if role_id else None
    if user is None:
        user = db.scalars(select(StaffUser).where(StaffUser.tenant_id == tenant.id, StaffUser.is_active.is_(True))
                          .order_by(StaffUser.created_at)).first()
    return user


def main() -> None:
    days = int(sys.argv[1]) if len(sys.argv) > 1 else 365
    days = max(1, min(days, 366))
    seed.R.seed(R.randint(1, 10**9))

    db = SessionLocal()
    try:
        tenants = db.scalars(select(Tenant).order_by(Tenant.created_at)).all()
        if not tenants:
            print("No tenants found — run `python -m app.seed` first.")
            return
        tenant = next((t for t in tenants if t.slug == "spice-garden"), tenants[0])
        tenant_id = tenant.id
        branches = db.scalars(select(Branch).where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))).all()
        if not branches:
            print(f"Tenant '{tenant.name}' has no active branches.")
            return
        print(f"Backfilling {days} days of history for '{tenant.name}' ({len(branches)} branch(es))…")
        branch_ids = [b.id for b in branches]
    finally:
        db.close()

    for branch_id in branch_ids:
        _clear_and_expenses(tenant_id, branch_id)
    for branch_id in branch_ids:
        _generate_history(tenant_id, branch_id, days)
    _live_service_and_summary(tenant_id)


def _clear_and_expenses(tenant_id, branch_id) -> None:
    db = SessionLocal()
    try:
        tenant = db.get(Tenant, tenant_id)
        branch = db.get(Branch, branch_id)
        cashier = _staff_for(db, tenant, branch, "cashier")
        accountant = _staff_for(db, tenant, branch, "accountant") or cashier
        owner = _staff_for(db, tenant, branch, "owner")
        print(f"  Clearing and rebuilding '{branch.name}'…")
        clear_history(db, tenant, branch)
        db.commit()
        expenses_year(db, tenant, branch, accountant, owner)
        db.commit()
    finally:
        db.close()


def _generate_history(tenant_id, branch_id, days) -> None:
    today = business_day()
    attempt = 0
    while True:
        db = SessionLocal()
        try:
            tenant = db.get(Tenant, tenant_id)
            branch = db.get(Branch, branch_id)
            menu_rows = db.scalars(select(MenuItem).where(MenuItem.tenant_id == tenant_id,
                                                          MenuItem.is_archived.is_(False))).all()
            variants = db.scalars(select(ItemVariant).where(ItemVariant.item_id.in_([m.id for m in menu_rows]))).all()
            by_item = {}
            for v in variants:
                by_item.setdefault(v.item_id, []).append(v)
            items = [(m, by_item.get(m.id, [])) for m in menu_rows]
            customers = db.scalars(select(Customer).where(Customer.tenant_id == tenant_id)).all()
            cashier = _staff_for(db, tenant, branch, "cashier")
            tables = db.scalars(select(DiningTable).where(DiningTable.branch_id == branch_id,
                                                          DiningTable.is_active.is_(True))).all()
            if not (items and customers and cashier and tables):
                print(f"  Skipping '{branch.name}' — missing menu/staff/tables.")
                return
            max_day = db.scalar(select(func.max(Order.order_day)).where(Order.branch_id == branch_id))
            start_back = days if max_day is None else (today - max_day).days - 1
            if start_back < 1:
                print(f"  '{branch.name}' already has its history.")
                return
            print(f"  Generating {start_back} day(s) of sales for '{branch.name}'…")
            seed.R.seed(R.randint(1, 10**9))
            seed.history(db, tenant, branch, items, customers, {"cashier": [cashier]}, tables,
                         days=days, start_back=start_back)
            return
        except OperationalError:
            db.rollback()
            attempt += 1
            if attempt > 30:
                raise
            print(f"  Connection dropped — reconnecting and resuming (attempt {attempt})…")
            time.sleep(2)
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()


def _live_service_and_summary(tenant_id) -> None:
    db = SessionLocal()
    try:
        seed.R.seed(R.randint(1, 10**9))
        seed.live_service(db, tenant_id)
        db.commit()
        total = db.scalar(select(func.count()).select_from(Invoice).join(Branch, Branch.id == Invoice.branch_id)
                          .where(Branch.tenant_id == tenant_id)) or 0
        print(f"Done. Invoices now in the database: {total}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
