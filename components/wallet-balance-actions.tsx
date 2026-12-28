"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Check, CircleAlert, LoaderCircle, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";

import { correctWalletAction, refillWalletAction } from "@/lib/server/actions/topups";
import type { OperationActionResult } from "@/lib/server/actions/operation-result";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Actor } from "@/server/access";
import { formatMoney } from "@/lib/format-money";

type WalletRow = { id: number; nama: string; stokSaldo: string | null };

function key(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "wallet-" + Date.now();
}

export function WalletBalanceActions({ actor, wallets }: { actor: Actor; wallets: WalletRow[] }) {
  const router = useRouter();
  const [walletId, setWalletId] = useState(wallets[0]?.id ? String(wallets[0].id) : "");
  const [refillAmount, setRefillAmount] = useState("");
  const [refillKey, setRefillKey] = useState(key);
  const [correctionKey, setCorrectionKey] = useState(key);
  const [correctionDirection, setCorrectionDirection] = useState<"increase" | "decrease">("increase");
  const [correctionAmount, setCorrectionAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run<T>(work: () => Promise<OperationActionResult<T>>, message: string, clear: () => void) {
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) {
        setError(result.message);
        return;
      }
      clear();
      setSuccess(message);
      router.refresh();
    });
  }

  function submitRefill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!walletId) {
      setError("Pilih wallet terlebih dahulu.");
      return;
    }
    run(() => refillWalletAction({ walletId: Number(walletId), amount: refillAmount, operationKey: refillKey }), "Saldo wallet berhasil diisi ulang.", () => { setRefillAmount(""); setRefillKey(key()); });
  }

  function submitCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!walletId) {
      setError("Pilih wallet terlebih dahulu.");
      return;
    }
    run(() => correctWalletAction({ walletId: Number(walletId), direction: correctionDirection, amount: correctionAmount, reason, operationKey: correctionKey }), "Koreksi saldo berhasil disimpan.", () => { setCorrectionAmount(""); setReason(""); setCorrectionKey(key()); });
  }

  if (!wallets.length) return <Alert><RefreshCw aria-hidden="true" /><AlertTitle>Wallet belum tersedia</AlertTitle><AlertDescription>Tambahkan wallet aktif dari Master wallet sebelum mencatat top up.</AlertDescription></Alert>;

  return <div className="flex flex-col gap-4" data-testid="wallet-balance-actions">
    {error ? <Alert variant="destructive" role="alert" aria-live="assertive"><CircleAlert aria-hidden="true" /><AlertTitle>Perubahan gagal</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
    {success ? <Alert role="status" aria-live="polite"><Check aria-hidden="true" /><AlertDescription>{success}</AlertDescription></Alert> : null}
    <Card size="sm">
      <CardHeader><CardTitle className="flex items-center gap-2"><RefreshCw aria-hidden="true" />Isi ulang saldo</CardTitle><CardDescription>Isi ulang mengurangi kas keluar dan menambah saldo wallet.</CardDescription></CardHeader>
      <CardContent><form onSubmit={submitRefill} className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)_auto]" data-testid="wallet-refill-form"><Field><FieldLabel htmlFor="refill-wallet">Wallet</FieldLabel><NativeSelect id="refill-wallet" className="w-full" value={walletId} onChange={(event) => setWalletId(event.target.value)} required>{wallets.map((wallet) => <NativeSelectOption key={wallet.id} value={String(wallet.id)}>{wallet.nama} · saldo {formatMoney(wallet.stokSaldo)}</NativeSelectOption>)}</NativeSelect></Field><Field><FieldLabel htmlFor="refill-amount">Nominal isi ulang</FieldLabel><Input id="refill-amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={refillAmount} onChange={(event) => setRefillAmount(event.target.value)} required /></Field><Button type="submit" className="self-end" disabled={pending}>{pending ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}Isi ulang</Button></form></CardContent>
    </Card>
    {actor.role === "admin" ? <Card size="sm">
      <CardHeader><CardTitle className="flex items-center gap-2"><SlidersHorizontal aria-hidden="true" />Koreksi saldo</CardTitle><CardDescription>Hanya admin. Pilih arah dan tulis alasan agar jejak kas tetap jelas.</CardDescription></CardHeader>
      <CardContent><form onSubmit={submitCorrection} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,180px)_minmax(0,220px)_minmax(0,1fr)_auto]" data-testid="wallet-correction-form"><Field><FieldLabel htmlFor="correction-wallet">Wallet</FieldLabel><NativeSelect id="correction-wallet" className="w-full" value={walletId} onChange={(event) => setWalletId(event.target.value)} required>{wallets.map((wallet) => <NativeSelectOption key={wallet.id} value={String(wallet.id)}>{wallet.nama}</NativeSelectOption>)}</NativeSelect></Field><Field><FieldLabel htmlFor="correction-direction">Arah koreksi</FieldLabel><NativeSelect id="correction-direction" className="w-full" value={correctionDirection} onChange={(event) => setCorrectionDirection(event.target.value as "increase" | "decrease")}><NativeSelectOption value="increase">Tambah saldo</NativeSelectOption><NativeSelectOption value="decrease">Kurangi saldo</NativeSelectOption></NativeSelect></Field><Field><FieldLabel htmlFor="correction-amount">Nominal</FieldLabel><Input id="correction-amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={correctionAmount} onChange={(event) => setCorrectionAmount(event.target.value)} required /></Field><Field><FieldLabel htmlFor="correction-reason">Alasan koreksi</FieldLabel><Input id="correction-reason" value={reason} onChange={(event) => setReason(event.target.value)} required placeholder="Contoh: Rekonsiliasi kas" /></Field><Button type="submit" variant="secondary" className="self-end" disabled={pending}>{pending ? <LoaderCircle className="animate-spin" /> : <Check />}Simpan koreksi</Button></form></CardContent>
    </Card> : null}
  </div>;
}
