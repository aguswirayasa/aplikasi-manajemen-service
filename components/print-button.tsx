"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";

export function PrintButton() {
  return <Button type="button" className="no-print" onClick={() => window.print()} data-testid="print-receipt"><Printer data-icon="inline-start" />Cetak</Button>;
}

