/** Serializable review state only. The model cannot issue an executable action. */
export type NoahSupportDraft = {
  kind: "support";
  ownerId: string;
  operationId: string;
  token: string;
  expiresAt: number;
  category: string;
  subject: string;
  body: string;
  bookingId?: string;
};

export type NoahSupportReceipt = {
  operationId: string;
  reference: string;
  status: string;
};
