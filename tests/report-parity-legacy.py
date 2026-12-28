"""Run the real legacy ReportService against the shared disposable fixture.

This process deliberately changes into app_fastapi before importing legacy
modules so its root .env and operational SQLite files are never read.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
APP_FASTAPI = ROOT / "app_fastapi"
os.chdir(APP_FASTAPI)
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
sys.path.insert(0, str(APP_FASTAPI))

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from database import Base  # noqa: E402
from models.finance import KasKeluar, KasMasuk, Retur, TopUp  # noqa: E402
from models.inventory import Sparepart, Wallet  # noqa: E402
from models.transaction import Penjualan, PenjualanItem, Service  # noqa: E402
from models.user import Cabang, User  # noqa: E402
from services.report import ReportService  # noqa: E402


SHARED_FIELDS = {
    "omzetSparepart": "omzet_sparepart",
    "omzetJasa": "omzet_jasa",
    "omzetTopup": "omzet_topup",
    "totalOmzet": "total_omzet",
    "labaSparepart": "laba_sparepart",
    "labaJasa": "laba_jasa",
    "labaTopup": "laba_topup",
    "totalLaba": "total_laba",
    "modalSparepart": "modal_sparepart",
    "modalJasa": "modal_jasa",
    "modalTopup": "modal_topup",
    "totalModal": "total_modal",
    "kasMasuk": "kas_masuk",
    "kasKeluar": "kas_keluar",
    "saldoKas": "saldo_kas",
}


def money(value: str) -> float:
    return float(Decimal(value))


def local_datetime(value: str) -> datetime:
    return datetime.fromisoformat(value)


def to_minor(value: Any) -> int:
    rounded = Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return int(rounded * 100)


def seed(db: Session, fixture: dict[str, Any]) -> None:
    db.add_all(
        [
            Cabang(id=row["id"], nama=row["name"], alamat="Parity fixture", aktif=True)
            for row in fixture["branches"]
        ]
    )
    db.flush()

    db.add_all(
        [
            PenjualanItem(
                id=item["id"],
                penjualan_id=sale["id"],
                sparepart_id=item["sparepartId"],
                jumlah=item["quantity"],
                harga_beli=money(item["buyPrice"]),
                harga_jual=money(item["sellPrice"]),
                subtotal=money(item["subtotal"]),
                laba=money(item["profit"]),
            )
            for sale in fixture["sales"]
            for item in sale["items"]
        ]
    )
    db.flush()

    db.add_all(
        [
            User(
                id=row["id"],
                username=row["username"],
                password="fixture-only",
                nama_lengkap=row["name"],
                role=row["role"],
                cabang_id=row["branchId"],
                aktif=True,
            )
            for row in fixture["users"]
        ]
    )
    db.flush()

    db.add_all(
        [
            Sparepart(
                id=row["id"],
                kode=row["code"],
                nama=row["name"],
                harga_beli=money(row["buyPrice"]),
                harga_jual=money(row["sellPrice"]),
                stok=row["stock"],
                cabang_id=row["branchId"],
            )
            for row in fixture["spareparts"]
        ]
    )
    db.flush()

    db.add_all(
        [
            Wallet(
                id=row["id"],
                nama=row["name"],
                stok_saldo=money(row["stockBalance"]),
                biaya_admin_default=money(row["defaultFee"]),
                cabang_id=row["branchId"],
            )
            for row in fixture["wallets"]
        ]
    )
    db.flush()

    db.add_all(
        [
            Penjualan(
                id=row["id"],
                no_nota=row["receipt"],
                tanggal=local_datetime(row["at"]),
                pelanggan=row["customer"],
                total=money(row["total"]),
                diskon=money(row["discount"]),
                laba=money(row["profit"]),
                status_pembayaran=row["paymentStatus"],
                dibayar=money(row["paid"]),
                sisa=money(row["remaining"]),
                cabang_id=row["branchId"],
                user_id=2 if row["branchId"] == 1 else 3,
                status="selesai",
            )
            for row in fixture["sales"]
        ]
    )
    db.flush()

    db.add_all(
        [
            Service(
                id=row["id"],
                no_nota=row["receipt"],
                tanggal=local_datetime(row["at"]),
                pelanggan=row["customer"],
                total_jasa=money(row["totalJasa"]),
                total_sparepart=money(row["totalSparepart"]),
                laba_jasa=money(row["labaJasa"]),
                laba_sparepart=money(row["labaSparepart"]),
                total=money(row["total"]),
                cabang_id=row["branchId"],
                user_id=2 if row["branchId"] == 1 else 3,
                status=row["status"],
            )
            for row in fixture["services"]
        ]
    )
    db.flush()

    db.add_all(
        [
            TopUp(
                id=row["id"],
                no_nota=row["receipt"],
                tanggal=local_datetime(row["at"]),
                pelanggan=row["customer"],
                wallet_id=row["walletId"],
                nominal=money(row["nominal"]),
                biaya_admin=money(row["adminFee"]),
                total_bayar=money(row["totalPaid"]),
                user_id=2 if row["branchId"] == 1 else 3,
                cabang_id=row["branchId"],
            )
            for row in fixture["topUps"]
        ]
    )
    db.flush()

    db.add_all(
        [
            Retur(
                id=row["id"],
                no_retur=row["receipt"],
                tanggal=local_datetime(row["at"]),
                tipe=row["type"],
                referensi_id=row["referenceId"],
                referensi_tipe=row["referenceType"],
                sparepart_id=row["sparepartId"],
                jumlah=row["quantity"],
                nominal=money(row["amount"]),
                keterangan=row["note"],
                cabang_id=row["branchId"],
                user_id=2 if row["branchId"] == 1 else 3,
            )
            for row in fixture["returns"]
        ]
    )
    db.flush()

    db.add_all(
        [
            KasMasuk(
                id=row["id"],
                tanggal=local_datetime(row["at"]),
                sumber=row["source"],
                referensi_id=row["referenceId"],
                nominal=money(row["amount"]),
                keterangan=row["note"],
                cabang_id=row["branchId"],
                user_id=2 if row["branchId"] == 1 else 3,
            )
            for row in fixture["cashIn"]
        ]
    )
    db.add_all(
        [
            KasKeluar(
                id=row["id"],
                tanggal=local_datetime(row["at"]),
                keperluan=row["source"],
                nominal=money(row["amount"]),
                keterangan=row["note"],
                cabang_id=row["branchId"],
                user_id=2 if row["branchId"] == 1 else 3,
            )
            for row in fixture["cashOut"]
        ]
    )
    db.commit()


def legacy_summary(raw: dict[str, Any]) -> dict[str, int]:
    return {target: to_minor(raw[legacy]) for target, legacy in SHARED_FIELDS.items()}


def run_reports(db: Session, fixture: dict[str, Any]) -> dict[str, Any]:
    results: dict[str, Any] = {}
    scopes: list[int | None] = [None] + [row["id"] for row in fixture["branches"]]
    for period_name, period in fixture["periods"].items():
        for branch_id in scopes:
            scope_name = "all" if branch_id is None else f"branch-{branch_id}"
            key = f"{period_name}:{scope_name}"
            if period_name == "daily":
                raw = ReportService.generate_daily_report(
                    db,
                    date.fromisoformat(period["from"]),
                    branch_id,
                )
            else:
                start = date.fromisoformat(period["from"])
                raw = ReportService.generate_monthly_report(db, start.year, start.month, branch_id)
            results[key] = {
                "summary": legacy_summary(raw["summary"]),
                "counts": {
                    "sales": len(raw["data"]["penjualan"]),
                    "services": len(raw["data"]["service"]),
                    "topUps": len(raw["data"]["topup"]),
                    "cashIn": len(raw["data"]["kas_masuk"]),
                    "cashOut": len(raw["data"]["kas_keluar"]),
                    "stock": len(raw["data"]["stok"]),
                },
            }
    return {"results": results}


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: report-parity-legacy.py <fixture.json>")
    fixture_path = Path(sys.argv[1])
    if not fixture_path.is_absolute():
        fixture_path = ROOT / fixture_path
    fixture_path = fixture_path.resolve()
    fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    try:
        Base.metadata.create_all(bind=engine)
        with Session(engine) as db:
            seed(db, fixture)
            print(json.dumps(run_reports(db, fixture), sort_keys=True))
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


if __name__ == "__main__":
    main()
