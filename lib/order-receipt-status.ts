type OrderReceiptStatus = { type: string; status: string; paymentStatus: string };

export function canDownloadOrderReceipt(order: OrderReceiptStatus) {
  return ["GROCERY", "BEAUTY", "FASHION", "RIDE"].includes(order.type) &&
    order.status === "COMPLETED" && order.paymentStatus === "PAID";
}
