import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function TopUpPage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="topups" searchParams={searchParams} />;
}
