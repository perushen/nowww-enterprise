type OrderReceiptStatus = { type: string; status: string; paymentStatus: string; cashRehearsal?: boolean };

export function canDownloadOrderReceipt(order: OrderReceiptStatus) {
  return !order.cashRehearsal && ["GROCERY", "BEAUTY", "FASHION", "RIDE"].includes(order.type) &&
    order.status === "COMPLETED" && order.paymentStatus === "PAID";
}
