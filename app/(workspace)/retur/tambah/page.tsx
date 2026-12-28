import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function ReturTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="returns" searchParams={searchParams} />;
}
