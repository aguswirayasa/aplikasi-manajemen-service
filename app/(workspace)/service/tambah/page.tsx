import { OperationFormRoute, type OperationalFormSearchParams } from "@/components/operation-form-route";

export default function ServiceTambahPage({ searchParams }: { searchParams: OperationalFormSearchParams }) {
  return <OperationFormRoute kind="repairs" searchParams={searchParams} />;
}
