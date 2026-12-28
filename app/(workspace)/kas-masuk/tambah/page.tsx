import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function KasMasukTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="cashIn" searchParams={searchParams} />;
}
