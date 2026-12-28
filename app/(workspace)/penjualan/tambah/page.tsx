import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function PenjualanTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="sales" searchParams={searchParams} />;
}
