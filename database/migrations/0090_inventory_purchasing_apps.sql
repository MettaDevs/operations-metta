-- Baris permissions, security_privileges, app_number_sequence_references, dan party_roles tetap ber-app_id 'core'
-- agar rilis N-1 (Workspace.core()) tetap kompatibel saat rollback.

INSERT INTO public.apps (
    id,
    name,
    version,
    status,
    database_name,
    description,
    has_ui,
    icon,
    navigation,
    created_at,
    updated_at
)
VALUES (
    'inventory',
    'Inventory',
    '1.0.0',
    'active',
    NULL,
    'Pengelolaan barang, stok per lokasi, mutasi, penyesuaian, dan opname stok.',
    TRUE,
    'package',
    NULL,
    now() AT TIME ZONE 'utc',
    now() AT TIME ZONE 'utc'
),
(
    'purchasing',
    'Pembelian',
    '1.0.0',
    'active',
    NULL,
    'Permintaan pembelian, purchase order, penerimaan barang, faktur, nota kredit, dan pembayaran ke vendor.',
    TRUE,
    'truck',
    NULL,
    now() AT TIME ZONE 'utc',
    now() AT TIME ZONE 'utc'
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    version = EXCLUDED.version,
    status = EXCLUDED.status,
    database_name = EXCLUDED.database_name,
    description = EXCLUDED.description,
    has_ui = EXCLUDED.has_ui,
    icon = EXCLUDED.icon,
    navigation = EXCLUDED.navigation,
    updated_at = EXCLUDED.updated_at;

UPDATE public.security_duties
SET app_id = 'inventory',
    updated_at = now() AT TIME ZONE 'utc'
WHERE tenant_id IS NULL
  AND code IN (
      'core.inventory-adjustment.inquire',
      'core.inventory-adjustment.manage',
      'core.inventory-count.count',
      'core.inventory-count.inquire',
      'core.inventory-count.manage',
      'core.inventory-item.inquire',
      'core.inventory-item.manage',
      'core.inventory-period.inquire',
      'core.inventory-period.manage',
      'core.inventory-report.inquire',
      'core.inventory-setup.inquire',
      'core.inventory-setup.manage',
      'core.inventory-transfer.inquire',
      'core.inventory-transfer.manage',
      'core.inventory-transfer.request',
      'core.inventory-transfer.ship'
  );

UPDATE public.security_duties
SET app_id = 'purchasing',
    updated_at = now() AT TIME ZONE 'utc'
WHERE tenant_id IS NULL
  AND code IN (
      'core.purchase-credit-memo.inquire',
      'core.purchase-credit-memo.manage',
      'core.purchase-invoice.inquire',
      'core.purchase-invoice.manage',
      'core.purchase-order.inquire',
      'core.purchase-order.manage',
      'core.purchase-receipt.inquire',
      'core.purchase-receipt.manage',
      'core.purchase-requisition.manage',
      'core.purchase-requisition.request',
      'core.vendor.inquire',
      'core.vendor.manage',
      'core.vendor-payment.inquire',
      'core.vendor-payment.manage'
  );
