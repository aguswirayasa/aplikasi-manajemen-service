import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function ServicePage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="repairs" searchParams={searchParams} />;
}
