import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function PenjualanPage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="sales" searchParams={searchParams} />;
}
