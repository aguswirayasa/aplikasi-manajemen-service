import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function ReturPage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="returns" searchParams={searchParams} />;
}
