import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function KasMasukPage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="cashIn" searchParams={searchParams} />;
}
