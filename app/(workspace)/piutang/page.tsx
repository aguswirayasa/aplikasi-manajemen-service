import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function PiutangPage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="receivables" searchParams={searchParams} />;
}
