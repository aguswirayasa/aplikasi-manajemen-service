import { OperationListPage, type OperationalSearchParams } from "@/components/operation-list-page";

export default function KasKeluarPage({ searchParams }: { searchParams: OperationalSearchParams }) {
  return <OperationListPage kind="cashOut" searchParams={searchParams} />;
}
