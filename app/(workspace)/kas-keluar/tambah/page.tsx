import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function KasKeluarTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="cashOut" searchParams={searchParams} />;
}
