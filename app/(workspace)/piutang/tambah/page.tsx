import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function PiutangTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="receivables" searchParams={searchParams} />;
}
