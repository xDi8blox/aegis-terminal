export interface PerpDraft {
  direction: "long" | "short";
  collateral: number;
  leverage: number;
}

export interface HedgeDraft {
  market: string | null;
  side: "yes" | "no";
  autoSide: boolean;
  spend: number;
  autoSize: boolean;
  coverage: number;
}
