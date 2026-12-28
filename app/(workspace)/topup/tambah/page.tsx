import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function TopUpTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="topups" searchParams={searchParams} />;
}
