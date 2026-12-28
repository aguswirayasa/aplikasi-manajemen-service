/** Service status flow: proses -> selesai -> dibayar. Cash-in is recorded only at dibayar. */
export const SERVICE_STATUS_LABELS = {
  proses: "Sedang proses",
  selesai: "Sudah selesai",
  dibayar: "Sudah dibayar",
} as const;

export function serviceStatusLabel(status: string): string {
  return SERVICE_STATUS_LABELS[status as keyof typeof SERVICE_STATUS_LABELS] ?? status;
}
