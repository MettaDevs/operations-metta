import { paymentTermsRoutes } from './payment-terms/payment-terms.routes.ts';
import { purchaseCreditMemoRoutes } from './purchase-credit-memo/purchase-credit-memo.routes.ts';
import { purchaseInvoiceRoutes } from './purchase-invoice/purchase-invoice.routes.ts';
import { purchaseOrderRoutes } from './purchase-order/purchase-order.routes.ts';
import { purchaseReturnRoutes } from './purchase-return/purchase-return.routes.ts';
import { receiptRoutes } from './receipt/receipt.routes.ts';
import { requisitionRoutes } from './requisition/requisition.routes.ts';
import { vendorLedgerRoutes } from './vendor-ledger/vendor-ledger.routes.ts';
import { vendorPaymentRoutes } from './vendor-payment/vendor-payment.routes.ts';
import { registerAttachmentRecordType } from '../../platform/attachments/index.ts';
import { vendorAttachments } from './vendor/vendor.attachments.ts';
import { vendorRoutes } from './vendor/vendor.routes.ts';

export function purchasingRoutes() {
    return {
        ...vendorRoutes(),
        ...paymentTermsRoutes(),
        ...requisitionRoutes(),
        ...purchaseOrderRoutes(),
        ...receiptRoutes(),
        ...purchaseReturnRoutes(),
        ...purchaseInvoiceRoutes(),
        ...purchaseCreditMemoRoutes(),
        ...vendorLedgerRoutes(),
        ...vendorPaymentRoutes(),
    };
}
// Tabel pembelian yang boleh diberi lampiran. Dipanggil src/main.ts sekali per proses.
export function registerPurchasingAttachments(): void {
    registerAttachmentRecordType(vendorAttachments);
}
export { purchaseOrderReport } from './purchase-order/purchase-order.report.ts';
export { purchaseReturnReport } from './purchase-return/purchase-return.report.ts';
export { receiptReport } from './receipt/receipt.report.ts';
export { vendorPaymentReport } from './vendor-payment/vendor-payment.report.ts';
