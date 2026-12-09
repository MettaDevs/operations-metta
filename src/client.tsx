// Dibuat `bun scripts/generate-client.ts` dari setiap berkas `.page.tsx`; jangan disunting tangan. `bun run build`
// dan `bun run dev` menulis ulang berkas ini, dan CI menolak berkas yang tidak mutakhir.
import { createRoute, createRouter } from '@tanstack/react-router';
import { healthcareEnCatalog as moduleLocale0 } from '../modules/healthcare/src/locale/en.ts';
import { pharmacyEnCatalog as moduleLocale1 } from '../modules/pharmacy/src/locale/en.ts';
import { page as modulesHealthcareSrcClinicalClusterClustersPage } from '../modules/healthcare/src/clinical/cluster/clusters.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/benefit-limit-categories.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/care-classes.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/chronic-diseases.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/diagnosis-cases.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/diagnosis-types.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsPage } from '../modules/healthcare/src/clinical/diagnosis-reference/discharge-conditions.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/discharge-statuses.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsPage } from '../modules/healthcare/src/clinical/diagnosis-reference/dosage-forms.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/medication-routes.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/operation-categories.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferencePrognosesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/prognoses.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesPage } from '../modules/healthcare/src/clinical/diagnosis-reference/supporting-devices.page.tsx';
import { page as modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsPage } from '../modules/healthcare/src/clinical/diagnosis-reference/usage-instructions.page.tsx';
import { page as modulesHealthcareSrcClinicalDrugDrugsPage } from '../modules/healthcare/src/clinical/drug/drugs.page.tsx';
import { page as modulesHealthcareSrcClinicalIcd10Icd10Page } from '../modules/healthcare/src/clinical/icd10/icd10.page.tsx';
import { page as modulesHealthcareSrcClinicalLifeCycleLifeCyclesPage } from '../modules/healthcare/src/clinical/life-cycle/life-cycles.page.tsx';
import { page as modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesPage } from '../modules/healthcare/src/clinical/procedure-category/procedure-categories.page.tsx';
import { page as modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsPage } from '../modules/healthcare/src/clinical/procedure-group/procedure-groups.page.tsx';
import { page as modulesHealthcareSrcClinicalProcedureProceduresPage } from '../modules/healthcare/src/clinical/procedure/procedures.page.tsx';
import { page as modulesHealthcareSrcClinicalVaccineVaccinesPage } from '../modules/healthcare/src/clinical/vaccine/vaccines.page.tsx';
import { page as modulesHealthcareSrcCoverageGuarantorGuarantorsPage } from '../modules/healthcare/src/coverage/guarantor/guarantors.page.tsx';
import { page as modulesHealthcareSrcCoveragePatientTypePatientTypesPage } from '../modules/healthcare/src/coverage/patient-type/patient-types.page.tsx';
import { page as modulesHealthcareSrcDashboardDashboardPage } from '../modules/healthcare/src/dashboard/dashboard.page.tsx';
import { page as modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectPage } from '../modules/healthcare/src/examination/queue/examination-legacy-redirect.page.tsx';
import { page as modulesHealthcareSrcExaminationQueueExaminationRedirectPage } from '../modules/healthcare/src/examination/queue/examination-redirect.page.tsx';
import { page as modulesHealthcareSrcExaminationQueueExaminationPage } from '../modules/healthcare/src/examination/queue/examination.page.tsx';
import { page as modulesHealthcareSrcExaminationQueueQueuePage } from '../modules/healthcare/src/examination/queue/queue.page.tsx';
import { page as modulesHealthcareSrcLaboratoryOrderLabOrderPage } from '../modules/healthcare/src/laboratory/order/lab-order.page.tsx';
import { page as modulesHealthcareSrcLaboratoryOrderLabOrdersPage } from '../modules/healthcare/src/laboratory/order/lab-orders.page.tsx';
import { page as modulesHealthcareSrcLaboratoryPackageLabPackagesPage } from '../modules/healthcare/src/laboratory/package/lab-packages.page.tsx';
import { page as modulesHealthcareSrcLaboratoryParameterLabParametersPage } from '../modules/healthcare/src/laboratory/parameter/lab-parameters.page.tsx';
import { page as modulesHealthcareSrcPatientPatientPatientsPage } from '../modules/healthcare/src/patient/patient/patients.page.tsx';
import { page as modulesHealthcareSrcPractitionerPractitionerPractitionersPage } from '../modules/healthcare/src/practitioner/practitioner/practitioners.page.tsx';
import { page as modulesHealthcareSrcPractitionerProfessionProfessionsPage } from '../modules/healthcare/src/practitioner/profession/professions.page.tsx';
import { page as modulesHealthcareSrcPractitionerSpecialtySpecialtiesPage } from '../modules/healthcare/src/practitioner/specialty/specialties.page.tsx';
import { page as modulesHealthcareSrcRegistrationVisitVisitNewPage } from '../modules/healthcare/src/registration/visit/visit-new.page.tsx';
import { page as modulesHealthcareSrcRegistrationVisitVisitPage } from '../modules/healthcare/src/registration/visit/visit.page.tsx';
import { page as modulesHealthcareSrcRegistrationVisitVisitsPage } from '../modules/healthcare/src/registration/visit/visits.page.tsx';
import { page as modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesPage } from '../modules/healthcare/src/service/practice-schedule/practice-schedules.page.tsx';
import { page as modulesHealthcareSrcServicePracticeSchedulePracticeSessionsPage } from '../modules/healthcare/src/service/practice-schedule/practice-sessions.page.tsx';
import { page as modulesHealthcareSrcServicePracticeScheduleScheduleParametersPage } from '../modules/healthcare/src/service/practice-schedule/schedule-parameters.page.tsx';
import { page as modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesPage } from '../modules/healthcare/src/service/practice-schedule/schedule-templates.page.tsx';
import { page as modulesHealthcareSrcServiceRoomRoomsPage } from '../modules/healthcare/src/service/room/rooms.page.tsx';
import { page as modulesHealthcareSrcServiceSectionSectionsPage } from '../modules/healthcare/src/service/section/sections.page.tsx';
import { page as modulesPharmacySrcDashboardDashboardPage } from '../modules/pharmacy/src/dashboard/dashboard.page.tsx';
import { page as modulesPharmacySrcDispensingDispensingFeeDispensingFeesPage } from '../modules/pharmacy/src/dispensing/dispensing-fee/dispensing-fees.page.tsx';
import { page as modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsPage } from '../modules/pharmacy/src/dispensing/otc-sale-location/otc-sale-locations.page.tsx';
import { page as modulesPharmacySrcDispensingOtcSaleOtcSalePage } from '../modules/pharmacy/src/dispensing/otc-sale/otc-sale.page.tsx';
import { page as modulesPharmacySrcDispensingOtcSaleOtcSalesPage } from '../modules/pharmacy/src/dispensing/otc-sale/otc-sales.page.tsx';
import { page as modulesPharmacySrcDispensingPrescriptionPrescriptionsPage } from '../modules/pharmacy/src/dispensing/prescription/prescriptions.page.tsx';
import { page as modulesPharmacySrcDispensingServiceLocationServiceLocationsPage } from '../modules/pharmacy/src/dispensing/service-location/service-locations.page.tsx';
import { page as modulesPharmacySrcDrugDrugClassDrugClassesPage } from '../modules/pharmacy/src/drug/drug-class/drug-classes.page.tsx';
import { page as modulesPharmacySrcDrugDrugPriceDrugPricesPage } from '../modules/pharmacy/src/drug/drug-price/drug-prices.page.tsx';
import { page as modulesPharmacySrcDrugDrugDrugsPage } from '../modules/pharmacy/src/drug/drug/drugs.page.tsx';
import { page as modulesPharmacySrcDrugGradingGroupGradingGroupsPage } from '../modules/pharmacy/src/drug/grading-group/grading-groups.page.tsx';
import { page as foundationBankBankAccountBankAccountsPage } from './foundation/bank/bank-account/bank-accounts.page.tsx';
import { page as foundationBillingClerkClerkPage } from './foundation/billing/clerk/clerk.page.tsx';
import { page as foundationBillingClerkClerksPage } from './foundation/billing/clerk/clerks.page.tsx';
import { page as foundationBillingDashboardDashboardPage } from './foundation/billing/dashboard/dashboard.page.tsx';
import { page as foundationBillingDiscountDiscountsPage } from './foundation/billing/discount/discounts.page.tsx';
import {
    page as foundationBillingInvoicePaymentPage,
    record as foundationBillingInvoicePaymentRecord,
} from './foundation/billing/invoice/payment.page.tsx';
import { page as foundationBillingInvoicePaymentsPage } from './foundation/billing/invoice/payments.page.tsx';
import { page as foundationBillingMerchantMerchantsPage } from './foundation/billing/merchant/merchants.page.tsx';
import { page as foundationBillingPaymentMethodPaymentMethodsPage } from './foundation/billing/payment-method/payment-methods.page.tsx';
import { page as foundationBillingReceivablePaymentReceivablePaymentsPage } from './foundation/billing/receivable-payment/receivable-payments.page.tsx';
import { page as foundationBillingSetupBillingSetupPage } from './foundation/billing/setup/billing-setup.page.tsx';
import { page as foundationCalendarCalendarsPage } from './foundation/calendar/calendars.page.tsx';
import { page as foundationCalendarWorkingTimeTemplatesPage } from './foundation/calendar/working-time-templates.page.tsx';
import { page as foundationCurrencyCurrenciesPage } from './foundation/currency/currencies.page.tsx';
import { page as foundationCurrencyExchangeRatesPage } from './foundation/currency/exchange-rates.page.tsx';
import { page as foundationInventoryAdjustmentAdjustmentsPage } from './foundation/inventory/adjustment/adjustments.page.tsx';
import { page as foundationInventoryCodeListFundingSourcesPage } from './foundation/inventory/code-list/funding-sources.page.tsx';
import { page as foundationInventoryCodeListProcurementProgramsPage } from './foundation/inventory/code-list/procurement-programs.page.tsx';
import { page as foundationInventoryCodeListReasonCodesPage } from './foundation/inventory/code-list/reason-codes.page.tsx';
import { page as foundationInventoryCodeListUnitsOfMeasurePage } from './foundation/inventory/code-list/units-of-measure.page.tsx';
import { page as foundationInventoryDashboardDashboardPage } from './foundation/inventory/dashboard/dashboard.page.tsx';
import { page as foundationInventoryInventoryPeriodInventoryPeriodsPage } from './foundation/inventory/inventory-period/inventory-periods.page.tsx';
import { page as foundationInventoryItemCategoryItemCategoriesPage } from './foundation/inventory/item-category/item-categories.page.tsx';
import { page as foundationInventoryItemLedgerItemLedgerEntriesPage } from './foundation/inventory/item-ledger/item-ledger-entries.page.tsx';
import { page as foundationInventoryItemUnitItemUnitsPage } from './foundation/inventory/item-unit/item-units.page.tsx';
import { page as foundationInventoryItemItemsPage } from './foundation/inventory/item/items.page.tsx';
import { page as foundationInventoryLocationLocationsPage } from './foundation/inventory/location/locations.page.tsx';
import { page as foundationInventorySetupInventorySetupPage } from './foundation/inventory/setup/inventory-setup.page.tsx';
import { page as foundationInventoryStockByLocationStockByLocationPage } from './foundation/inventory/stock-by-location/stock-by-location.page.tsx';
import { page as foundationInventoryStockCountStockCountsPage } from './foundation/inventory/stock-count/stock-counts.page.tsx';
import { page as foundationInventoryTrackingCodeItemTrackingCodesPage } from './foundation/inventory/tracking-code/item-tracking-codes.page.tsx';
import { page as foundationInventoryTransferTransferOrdersPage } from './foundation/inventory/transfer/transfer-orders.page.tsx';
import { page as foundationInventoryTransferTransferReceiptsPage } from './foundation/inventory/transfer/transfer-receipts.page.tsx';
import { page as foundationInventoryTransferTransferShipmentsPage } from './foundation/inventory/transfer/transfer-shipments.page.tsx';
import {
    page as foundationInventoryWarehouseEmployeeWarehouseEmployeesPage,
    record as foundationInventoryWarehouseEmployeeWarehouseEmployeesRecord,
} from './foundation/inventory/warehouse-employee/warehouse-employees.page.tsx';
import { page as foundationNumberSequenceNumberSequencesPage } from './foundation/number-sequence/number-sequences.page.tsx';
import { page as foundationPricingChargeComponentChargeComponentsPage } from './foundation/pricing/charge-component/charge-components.page.tsx';
import { page as foundationPricingPriceGroupPriceGroupsPage } from './foundation/pricing/price-group/price-groups.page.tsx';
import { page as foundationPurchasingDashboardDashboardPage } from './foundation/purchasing/dashboard/dashboard.page.tsx';
import { page as foundationPurchasingPaymentTermsPaymentTermsPage } from './foundation/purchasing/payment-terms/payment-terms.page.tsx';
import {
    page as foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage,
    record as foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosRecord,
} from './foundation/purchasing/purchase-credit-memo/purchase-credit-memos.page.tsx';
import {
    page as foundationPurchasingPurchaseInvoicePurchaseInvoicesPage,
    record as foundationPurchasingPurchaseInvoicePurchaseInvoicesRecord,
} from './foundation/purchasing/purchase-invoice/purchase-invoices.page.tsx';
import {
    page as foundationPurchasingPurchaseOrderPurchaseOrdersPage,
    record as foundationPurchasingPurchaseOrderPurchaseOrdersRecord,
} from './foundation/purchasing/purchase-order/purchase-orders.page.tsx';
import {
    page as foundationPurchasingReceiptReceiptsPage,
    record as foundationPurchasingReceiptReceiptsRecord,
} from './foundation/purchasing/receipt/receipts.page.tsx';
import { page as foundationPurchasingRequisitionRequisitionsPage } from './foundation/purchasing/requisition/requisitions.page.tsx';
import { page as foundationPurchasingVendorLedgerVendorLedgerPage } from './foundation/purchasing/vendor-ledger/vendor-ledger.page.tsx';
import {
    page as foundationPurchasingVendorPaymentVendorPaymentsPage,
    record as foundationPurchasingVendorPaymentVendorPaymentsRecord,
} from './foundation/purchasing/vendor-payment/vendor-payments.page.tsx';
import { page as foundationPurchasingVendorVendorsPage } from './foundation/purchasing/vendor/vendors.page.tsx';
import { page as foundationSatusehatDashboardPage } from './foundation/satusehat/dashboard.page.tsx';
import { page as foundationSatusehatEncountersPage } from './foundation/satusehat/encounters.page.tsx';
import { page as foundationSatusehatSettingsPage } from './foundation/satusehat/settings.page.tsx';
import { page as platformAccessAccessPage } from './platform/access/access.page.tsx';
import { page as platformAccessRolesPage } from './platform/access/roles.page.tsx';
import { page as platformAccessSecurityConfigurationPage } from './platform/access/security-configuration.page.tsx';
import { page as platformAddressBookDuplicateSettingsPage } from './platform/address-book/duplicate-settings.page.tsx';
import { page as platformAddressBookGlobalAddressBookPage } from './platform/address-book/global-address-book.page.tsx';
import { page as platformAddressBookOccupationsPage } from './platform/address-book/occupations.page.tsx';
import { page as platformDashboardDashboardPage } from './platform/dashboard/dashboard.page.tsx';
import { page as platformDataSharingDataSharingPage } from './platform/data-sharing/data-sharing.page.tsx';
import { page as platformGeographyAddressSetupPage } from './platform/geography/address-setup.page.tsx';
import { page as platformIdentityPreferencesPage } from './platform/identity/preferences.page.tsx';
import { page as platformIdentityProfilePage } from './platform/identity/profile.page.tsx';
import { page as platformOrganizationHierarchiesPage } from './platform/organization/hierarchies.page.tsx';
import { page as platformOrganizationLegalEntitiesPage } from './platform/organization/legal-entities.page.tsx';
import { page as platformOrganizationOperatingUnitsPage } from './platform/organization/operating-units.page.tsx';
import { page as platformReportingLetterheadsPage } from './platform/reporting/letterheads.page.tsx';
import { page as platformReportingReportLayoutsPage } from './platform/reporting/report-layouts.page.tsx';
import { page as platformShellHomePage } from './platform/shell/home.page.tsx';
import { page as platformShellLoginPage } from './platform/shell/login.page.tsx';
import { registerLocaleCatalog } from './platform/i18n/index.ts';
import {
    appLayoutRoute,
    authLayoutRoute,
    previousPathRoute,
    rootRoute,
    routerOptions,
    startClient,
    type RecordPages,
} from './platform/shell/index.ts';

registerLocaleCatalog(moduleLocale0);
registerLocaleCatalog(moduleLocale1);

const modulesHealthcareSrcClinicalClusterClustersRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcClinicalClusterClustersPage.path,
    component: modulesHealthcareSrcClinicalClusterClustersPage.component,
    validateSearch:
        modulesHealthcareSrcClinicalClusterClustersPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcClinicalClusterClustersPage.title,
        usageCategory:
            modulesHealthcareSrcClinicalClusterClustersPage.usageCategory,
    },
});

const modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferencePrognosesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferencePrognosesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferencePrognosesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferencePrognosesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferencePrognosesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferencePrognosesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsPage.path,
        component:
            modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalDrugDrugsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcClinicalDrugDrugsPage.path,
    component: modulesHealthcareSrcClinicalDrugDrugsPage.component,
    validateSearch: modulesHealthcareSrcClinicalDrugDrugsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcClinicalDrugDrugsPage.title,
        usageCategory: modulesHealthcareSrcClinicalDrugDrugsPage.usageCategory,
    },
});

const modulesHealthcareSrcClinicalIcd10Icd10Route = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcClinicalIcd10Icd10Page.path,
    component: modulesHealthcareSrcClinicalIcd10Icd10Page.component,
    validateSearch: modulesHealthcareSrcClinicalIcd10Icd10Page.validateSearch,
    staticData: {
        title: modulesHealthcareSrcClinicalIcd10Icd10Page.title,
        usageCategory: modulesHealthcareSrcClinicalIcd10Icd10Page.usageCategory,
    },
});

const modulesHealthcareSrcClinicalLifeCycleLifeCyclesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcClinicalLifeCycleLifeCyclesPage.path,
    component: modulesHealthcareSrcClinicalLifeCycleLifeCyclesPage.component,
    validateSearch:
        modulesHealthcareSrcClinicalLifeCycleLifeCyclesPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcClinicalLifeCycleLifeCyclesPage.title,
        usageCategory:
            modulesHealthcareSrcClinicalLifeCycleLifeCyclesPage.usageCategory,
    },
});

const modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesPage.path,
        component:
            modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsPage.path,
        component:
            modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsPage.component,
        validateSearch:
            modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsPage.title,
            usageCategory:
                modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsPage.usageCategory,
        },
    });

const modulesHealthcareSrcClinicalProcedureProceduresRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcClinicalProcedureProceduresPage.path,
    component: modulesHealthcareSrcClinicalProcedureProceduresPage.component,
    validateSearch:
        modulesHealthcareSrcClinicalProcedureProceduresPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcClinicalProcedureProceduresPage.title,
        usageCategory:
            modulesHealthcareSrcClinicalProcedureProceduresPage.usageCategory,
    },
});

const modulesHealthcareSrcClinicalVaccineVaccinesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcClinicalVaccineVaccinesPage.path,
    component: modulesHealthcareSrcClinicalVaccineVaccinesPage.component,
    validateSearch:
        modulesHealthcareSrcClinicalVaccineVaccinesPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcClinicalVaccineVaccinesPage.title,
        usageCategory:
            modulesHealthcareSrcClinicalVaccineVaccinesPage.usageCategory,
    },
});

const modulesHealthcareSrcCoverageGuarantorGuarantorsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcCoverageGuarantorGuarantorsPage.path,
    component: modulesHealthcareSrcCoverageGuarantorGuarantorsPage.component,
    validateSearch:
        modulesHealthcareSrcCoverageGuarantorGuarantorsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcCoverageGuarantorGuarantorsPage.title,
        usageCategory:
            modulesHealthcareSrcCoverageGuarantorGuarantorsPage.usageCategory,
    },
});

const modulesHealthcareSrcCoveragePatientTypePatientTypesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcCoveragePatientTypePatientTypesPage.path,
    component:
        modulesHealthcareSrcCoveragePatientTypePatientTypesPage.component,
    validateSearch:
        modulesHealthcareSrcCoveragePatientTypePatientTypesPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcCoveragePatientTypePatientTypesPage.title,
        usageCategory:
            modulesHealthcareSrcCoveragePatientTypePatientTypesPage.usageCategory,
    },
});

const modulesHealthcareSrcDashboardDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcDashboardDashboardPage.path,
    component: modulesHealthcareSrcDashboardDashboardPage.component,
    staticData: {
        title: modulesHealthcareSrcDashboardDashboardPage.title,
        usageCategory: modulesHealthcareSrcDashboardDashboardPage.usageCategory,
    },
});

const modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectPage.path,
        component:
            modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectPage.component,
        staticData: {
            title: modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectPage.title,
            usageCategory:
                modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectPage.usageCategory,
        },
    });

const modulesHealthcareSrcExaminationQueueExaminationRedirectRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcExaminationQueueExaminationRedirectPage.path,
        component:
            modulesHealthcareSrcExaminationQueueExaminationRedirectPage.component,
        staticData: {
            title: modulesHealthcareSrcExaminationQueueExaminationRedirectPage.title,
            usageCategory:
                modulesHealthcareSrcExaminationQueueExaminationRedirectPage.usageCategory,
        },
    });

const modulesHealthcareSrcExaminationQueueExaminationRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcExaminationQueueExaminationPage.path,
    component: modulesHealthcareSrcExaminationQueueExaminationPage.component,
    staticData: {
        title: modulesHealthcareSrcExaminationQueueExaminationPage.title,
        usageCategory:
            modulesHealthcareSrcExaminationQueueExaminationPage.usageCategory,
    },
});

const modulesHealthcareSrcExaminationQueueQueueRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcExaminationQueueQueuePage.path,
    component: modulesHealthcareSrcExaminationQueueQueuePage.component,
    validateSearch:
        modulesHealthcareSrcExaminationQueueQueuePage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcExaminationQueueQueuePage.title,
        usageCategory:
            modulesHealthcareSrcExaminationQueueQueuePage.usageCategory,
    },
});

const modulesHealthcareSrcLaboratoryOrderLabOrderRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcLaboratoryOrderLabOrderPage.path,
    component: modulesHealthcareSrcLaboratoryOrderLabOrderPage.component,
    staticData: {
        title: modulesHealthcareSrcLaboratoryOrderLabOrderPage.title,
        usageCategory:
            modulesHealthcareSrcLaboratoryOrderLabOrderPage.usageCategory,
    },
});

const modulesHealthcareSrcLaboratoryOrderLabOrdersRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcLaboratoryOrderLabOrdersPage.path,
    component: modulesHealthcareSrcLaboratoryOrderLabOrdersPage.component,
    validateSearch:
        modulesHealthcareSrcLaboratoryOrderLabOrdersPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcLaboratoryOrderLabOrdersPage.title,
        usageCategory:
            modulesHealthcareSrcLaboratoryOrderLabOrdersPage.usageCategory,
    },
});

const modulesHealthcareSrcLaboratoryPackageLabPackagesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcLaboratoryPackageLabPackagesPage.path,
    component: modulesHealthcareSrcLaboratoryPackageLabPackagesPage.component,
    validateSearch:
        modulesHealthcareSrcLaboratoryPackageLabPackagesPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcLaboratoryPackageLabPackagesPage.title,
        usageCategory:
            modulesHealthcareSrcLaboratoryPackageLabPackagesPage.usageCategory,
    },
});

const modulesHealthcareSrcLaboratoryParameterLabParametersRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcLaboratoryParameterLabParametersPage.path,
    component:
        modulesHealthcareSrcLaboratoryParameterLabParametersPage.component,
    staticData: {
        title: modulesHealthcareSrcLaboratoryParameterLabParametersPage.title,
        usageCategory:
            modulesHealthcareSrcLaboratoryParameterLabParametersPage.usageCategory,
    },
});

const modulesHealthcareSrcPatientPatientPatientsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcPatientPatientPatientsPage.path,
    component: modulesHealthcareSrcPatientPatientPatientsPage.component,
    validateSearch:
        modulesHealthcareSrcPatientPatientPatientsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcPatientPatientPatientsPage.title,
        usageCategory:
            modulesHealthcareSrcPatientPatientPatientsPage.usageCategory,
    },
});

const modulesHealthcareSrcPractitionerPractitionerPractitionersRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcPractitionerPractitionerPractitionersPage.path,
        component:
            modulesHealthcareSrcPractitionerPractitionerPractitionersPage.component,
        validateSearch:
            modulesHealthcareSrcPractitionerPractitionerPractitionersPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcPractitionerPractitionerPractitionersPage.title,
            usageCategory:
                modulesHealthcareSrcPractitionerPractitionerPractitionersPage.usageCategory,
        },
    });

const modulesHealthcareSrcPractitionerProfessionProfessionsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcPractitionerProfessionProfessionsPage.path,
    component:
        modulesHealthcareSrcPractitionerProfessionProfessionsPage.component,
    validateSearch:
        modulesHealthcareSrcPractitionerProfessionProfessionsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcPractitionerProfessionProfessionsPage.title,
        usageCategory:
            modulesHealthcareSrcPractitionerProfessionProfessionsPage.usageCategory,
    },
});

const modulesHealthcareSrcPractitionerSpecialtySpecialtiesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcPractitionerSpecialtySpecialtiesPage.path,
    component:
        modulesHealthcareSrcPractitionerSpecialtySpecialtiesPage.component,
    validateSearch:
        modulesHealthcareSrcPractitionerSpecialtySpecialtiesPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcPractitionerSpecialtySpecialtiesPage.title,
        usageCategory:
            modulesHealthcareSrcPractitionerSpecialtySpecialtiesPage.usageCategory,
    },
});

const modulesHealthcareSrcRegistrationVisitVisitNewRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcRegistrationVisitVisitNewPage.path,
    component: modulesHealthcareSrcRegistrationVisitVisitNewPage.component,
    validateSearch:
        modulesHealthcareSrcRegistrationVisitVisitNewPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcRegistrationVisitVisitNewPage.title,
        usageCategory:
            modulesHealthcareSrcRegistrationVisitVisitNewPage.usageCategory,
    },
});

const modulesHealthcareSrcRegistrationVisitVisitRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcRegistrationVisitVisitPage.path,
    component: modulesHealthcareSrcRegistrationVisitVisitPage.component,
    validateSearch:
        modulesHealthcareSrcRegistrationVisitVisitPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcRegistrationVisitVisitPage.title,
        usageCategory:
            modulesHealthcareSrcRegistrationVisitVisitPage.usageCategory,
    },
});

const modulesHealthcareSrcRegistrationVisitVisitsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcRegistrationVisitVisitsPage.path,
    component: modulesHealthcareSrcRegistrationVisitVisitsPage.component,
    validateSearch:
        modulesHealthcareSrcRegistrationVisitVisitsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcRegistrationVisitVisitsPage.title,
        usageCategory:
            modulesHealthcareSrcRegistrationVisitVisitsPage.usageCategory,
    },
});

const modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesPage.path,
        component:
            modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesPage.component,
        validateSearch:
            modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesPage.title,
            usageCategory:
                modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesPage.usageCategory,
        },
    });

const modulesHealthcareSrcServicePracticeSchedulePracticeSessionsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcServicePracticeSchedulePracticeSessionsPage.path,
        component:
            modulesHealthcareSrcServicePracticeSchedulePracticeSessionsPage.component,
        validateSearch:
            modulesHealthcareSrcServicePracticeSchedulePracticeSessionsPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcServicePracticeSchedulePracticeSessionsPage.title,
            usageCategory:
                modulesHealthcareSrcServicePracticeSchedulePracticeSessionsPage.usageCategory,
        },
    });

const modulesHealthcareSrcServicePracticeScheduleScheduleParametersRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcServicePracticeScheduleScheduleParametersPage.path,
        component:
            modulesHealthcareSrcServicePracticeScheduleScheduleParametersPage.component,
        staticData: {
            title: modulesHealthcareSrcServicePracticeScheduleScheduleParametersPage.title,
            usageCategory:
                modulesHealthcareSrcServicePracticeScheduleScheduleParametersPage.usageCategory,
        },
    });

const modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesPage.path,
        component:
            modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesPage.component,
        validateSearch:
            modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesPage.validateSearch,
        staticData: {
            title: modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesPage.title,
            usageCategory:
                modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesPage.usageCategory,
        },
    });

const modulesHealthcareSrcServiceRoomRoomsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcServiceRoomRoomsPage.path,
    component: modulesHealthcareSrcServiceRoomRoomsPage.component,
    validateSearch: modulesHealthcareSrcServiceRoomRoomsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcServiceRoomRoomsPage.title,
        usageCategory: modulesHealthcareSrcServiceRoomRoomsPage.usageCategory,
    },
});

const modulesHealthcareSrcServiceSectionSectionsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesHealthcareSrcServiceSectionSectionsPage.path,
    component: modulesHealthcareSrcServiceSectionSectionsPage.component,
    validateSearch:
        modulesHealthcareSrcServiceSectionSectionsPage.validateSearch,
    staticData: {
        title: modulesHealthcareSrcServiceSectionSectionsPage.title,
        usageCategory:
            modulesHealthcareSrcServiceSectionSectionsPage.usageCategory,
    },
});

const modulesPharmacySrcDashboardDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDashboardDashboardPage.path,
    component: modulesPharmacySrcDashboardDashboardPage.component,
    staticData: {
        title: modulesPharmacySrcDashboardDashboardPage.title,
        usageCategory: modulesPharmacySrcDashboardDashboardPage.usageCategory,
    },
});

const modulesPharmacySrcDispensingDispensingFeeDispensingFeesRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesPharmacySrcDispensingDispensingFeeDispensingFeesPage.path,
        component:
            modulesPharmacySrcDispensingDispensingFeeDispensingFeesPage.component,
        validateSearch:
            modulesPharmacySrcDispensingDispensingFeeDispensingFeesPage.validateSearch,
        staticData: {
            title: modulesPharmacySrcDispensingDispensingFeeDispensingFeesPage.title,
            usageCategory:
                modulesPharmacySrcDispensingDispensingFeeDispensingFeesPage.usageCategory,
        },
    });

const modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsPage.path,
        component:
            modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsPage.component,
        validateSearch:
            modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsPage.validateSearch,
        staticData: {
            title: modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsPage.title,
            usageCategory:
                modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsPage.usageCategory,
        },
    });

const modulesPharmacySrcDispensingOtcSaleOtcSaleRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDispensingOtcSaleOtcSalePage.path,
    component: modulesPharmacySrcDispensingOtcSaleOtcSalePage.component,
    staticData: {
        title: modulesPharmacySrcDispensingOtcSaleOtcSalePage.title,
        usageCategory:
            modulesPharmacySrcDispensingOtcSaleOtcSalePage.usageCategory,
    },
});

const modulesPharmacySrcDispensingOtcSaleOtcSalesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDispensingOtcSaleOtcSalesPage.path,
    component: modulesPharmacySrcDispensingOtcSaleOtcSalesPage.component,
    validateSearch:
        modulesPharmacySrcDispensingOtcSaleOtcSalesPage.validateSearch,
    staticData: {
        title: modulesPharmacySrcDispensingOtcSaleOtcSalesPage.title,
        usageCategory:
            modulesPharmacySrcDispensingOtcSaleOtcSalesPage.usageCategory,
    },
});

const modulesPharmacySrcDispensingPrescriptionPrescriptionsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDispensingPrescriptionPrescriptionsPage.path,
    component:
        modulesPharmacySrcDispensingPrescriptionPrescriptionsPage.component,
    validateSearch:
        modulesPharmacySrcDispensingPrescriptionPrescriptionsPage.validateSearch,
    staticData: {
        title: modulesPharmacySrcDispensingPrescriptionPrescriptionsPage.title,
        usageCategory:
            modulesPharmacySrcDispensingPrescriptionPrescriptionsPage.usageCategory,
    },
});

const modulesPharmacySrcDispensingServiceLocationServiceLocationsRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: modulesPharmacySrcDispensingServiceLocationServiceLocationsPage.path,
        component:
            modulesPharmacySrcDispensingServiceLocationServiceLocationsPage.component,
        validateSearch:
            modulesPharmacySrcDispensingServiceLocationServiceLocationsPage.validateSearch,
        staticData: {
            title: modulesPharmacySrcDispensingServiceLocationServiceLocationsPage.title,
            usageCategory:
                modulesPharmacySrcDispensingServiceLocationServiceLocationsPage.usageCategory,
        },
    });

const modulesPharmacySrcDrugDrugClassDrugClassesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDrugDrugClassDrugClassesPage.path,
    component: modulesPharmacySrcDrugDrugClassDrugClassesPage.component,
    validateSearch:
        modulesPharmacySrcDrugDrugClassDrugClassesPage.validateSearch,
    staticData: {
        title: modulesPharmacySrcDrugDrugClassDrugClassesPage.title,
        usageCategory:
            modulesPharmacySrcDrugDrugClassDrugClassesPage.usageCategory,
    },
});

const modulesPharmacySrcDrugDrugPriceDrugPricesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDrugDrugPriceDrugPricesPage.path,
    component: modulesPharmacySrcDrugDrugPriceDrugPricesPage.component,
    validateSearch:
        modulesPharmacySrcDrugDrugPriceDrugPricesPage.validateSearch,
    staticData: {
        title: modulesPharmacySrcDrugDrugPriceDrugPricesPage.title,
        usageCategory:
            modulesPharmacySrcDrugDrugPriceDrugPricesPage.usageCategory,
    },
});

const modulesPharmacySrcDrugDrugDrugsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDrugDrugDrugsPage.path,
    component: modulesPharmacySrcDrugDrugDrugsPage.component,
    validateSearch: modulesPharmacySrcDrugDrugDrugsPage.validateSearch,
    staticData: {
        title: modulesPharmacySrcDrugDrugDrugsPage.title,
        usageCategory: modulesPharmacySrcDrugDrugDrugsPage.usageCategory,
    },
});

const modulesPharmacySrcDrugGradingGroupGradingGroupsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: modulesPharmacySrcDrugGradingGroupGradingGroupsPage.path,
    component: modulesPharmacySrcDrugGradingGroupGradingGroupsPage.component,
    validateSearch:
        modulesPharmacySrcDrugGradingGroupGradingGroupsPage.validateSearch,
    staticData: {
        title: modulesPharmacySrcDrugGradingGroupGradingGroupsPage.title,
        usageCategory:
            modulesPharmacySrcDrugGradingGroupGradingGroupsPage.usageCategory,
    },
});

const foundationBankBankAccountBankAccountsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBankBankAccountBankAccountsPage.path,
    component: foundationBankBankAccountBankAccountsPage.component,
    validateSearch: foundationBankBankAccountBankAccountsPage.validateSearch,
    staticData: {
        title: foundationBankBankAccountBankAccountsPage.title,
        usageCategory: foundationBankBankAccountBankAccountsPage.usageCategory,
    },
});

const foundationBillingClerkClerkRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingClerkClerkPage.path,
    component: foundationBillingClerkClerkPage.component,
    staticData: {
        title: foundationBillingClerkClerkPage.title,
        usageCategory: foundationBillingClerkClerkPage.usageCategory,
    },
});

const foundationBillingClerkClerksRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingClerkClerksPage.path,
    component: foundationBillingClerkClerksPage.component,
    validateSearch: foundationBillingClerkClerksPage.validateSearch,
    staticData: {
        title: foundationBillingClerkClerksPage.title,
        usageCategory: foundationBillingClerkClerksPage.usageCategory,
    },
});

const foundationBillingDashboardDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingDashboardDashboardPage.path,
    component: foundationBillingDashboardDashboardPage.component,
    staticData: {
        title: foundationBillingDashboardDashboardPage.title,
        usageCategory: foundationBillingDashboardDashboardPage.usageCategory,
    },
});

const foundationBillingDiscountDiscountsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingDiscountDiscountsPage.path,
    component: foundationBillingDiscountDiscountsPage.component,
    validateSearch: foundationBillingDiscountDiscountsPage.validateSearch,
    staticData: {
        title: foundationBillingDiscountDiscountsPage.title,
        usageCategory: foundationBillingDiscountDiscountsPage.usageCategory,
    },
});

const foundationBillingInvoicePaymentRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingInvoicePaymentPage.path,
    component: foundationBillingInvoicePaymentPage.component,
    staticData: {
        title: foundationBillingInvoicePaymentPage.title,
        usageCategory: foundationBillingInvoicePaymentPage.usageCategory,
    },
});

const foundationBillingInvoicePaymentsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingInvoicePaymentsPage.path,
    component: foundationBillingInvoicePaymentsPage.component,
    validateSearch: foundationBillingInvoicePaymentsPage.validateSearch,
    staticData: {
        title: foundationBillingInvoicePaymentsPage.title,
        usageCategory: foundationBillingInvoicePaymentsPage.usageCategory,
    },
});

const foundationBillingMerchantMerchantsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingMerchantMerchantsPage.path,
    component: foundationBillingMerchantMerchantsPage.component,
    validateSearch: foundationBillingMerchantMerchantsPage.validateSearch,
    staticData: {
        title: foundationBillingMerchantMerchantsPage.title,
        usageCategory: foundationBillingMerchantMerchantsPage.usageCategory,
    },
});

const foundationBillingPaymentMethodPaymentMethodsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingPaymentMethodPaymentMethodsPage.path,
    component: foundationBillingPaymentMethodPaymentMethodsPage.component,
    validateSearch:
        foundationBillingPaymentMethodPaymentMethodsPage.validateSearch,
    staticData: {
        title: foundationBillingPaymentMethodPaymentMethodsPage.title,
        usageCategory:
            foundationBillingPaymentMethodPaymentMethodsPage.usageCategory,
    },
});

const foundationBillingReceivablePaymentReceivablePaymentsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingReceivablePaymentReceivablePaymentsPage.path,
    component:
        foundationBillingReceivablePaymentReceivablePaymentsPage.component,
    validateSearch:
        foundationBillingReceivablePaymentReceivablePaymentsPage.validateSearch,
    staticData: {
        title: foundationBillingReceivablePaymentReceivablePaymentsPage.title,
        usageCategory:
            foundationBillingReceivablePaymentReceivablePaymentsPage.usageCategory,
    },
});

const foundationBillingSetupBillingSetupRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationBillingSetupBillingSetupPage.path,
    component: foundationBillingSetupBillingSetupPage.component,
    staticData: {
        title: foundationBillingSetupBillingSetupPage.title,
        usageCategory: foundationBillingSetupBillingSetupPage.usageCategory,
    },
});

const foundationCalendarCalendarsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationCalendarCalendarsPage.path,
    component: foundationCalendarCalendarsPage.component,
    validateSearch: foundationCalendarCalendarsPage.validateSearch,
    staticData: {
        title: foundationCalendarCalendarsPage.title,
        usageCategory: foundationCalendarCalendarsPage.usageCategory,
    },
});

const foundationCalendarWorkingTimeTemplatesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationCalendarWorkingTimeTemplatesPage.path,
    component: foundationCalendarWorkingTimeTemplatesPage.component,
    validateSearch: foundationCalendarWorkingTimeTemplatesPage.validateSearch,
    staticData: {
        title: foundationCalendarWorkingTimeTemplatesPage.title,
        usageCategory: foundationCalendarWorkingTimeTemplatesPage.usageCategory,
    },
});

const foundationCurrencyCurrenciesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationCurrencyCurrenciesPage.path,
    component: foundationCurrencyCurrenciesPage.component,
    staticData: {
        title: foundationCurrencyCurrenciesPage.title,
        usageCategory: foundationCurrencyCurrenciesPage.usageCategory,
    },
});

const foundationCurrencyExchangeRatesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationCurrencyExchangeRatesPage.path,
    component: foundationCurrencyExchangeRatesPage.component,
    staticData: {
        title: foundationCurrencyExchangeRatesPage.title,
        usageCategory: foundationCurrencyExchangeRatesPage.usageCategory,
    },
});

const foundationInventoryAdjustmentAdjustmentsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryAdjustmentAdjustmentsPage.path,
    component: foundationInventoryAdjustmentAdjustmentsPage.component,
    validateSearch: foundationInventoryAdjustmentAdjustmentsPage.validateSearch,
    staticData: {
        title: foundationInventoryAdjustmentAdjustmentsPage.title,
        usageCategory:
            foundationInventoryAdjustmentAdjustmentsPage.usageCategory,
    },
});

const foundationInventoryCodeListFundingSourcesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryCodeListFundingSourcesPage.path,
    component: foundationInventoryCodeListFundingSourcesPage.component,
    validateSearch:
        foundationInventoryCodeListFundingSourcesPage.validateSearch,
    staticData: {
        title: foundationInventoryCodeListFundingSourcesPage.title,
        usageCategory:
            foundationInventoryCodeListFundingSourcesPage.usageCategory,
    },
});

const foundationInventoryCodeListProcurementProgramsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryCodeListProcurementProgramsPage.path,
    component: foundationInventoryCodeListProcurementProgramsPage.component,
    validateSearch:
        foundationInventoryCodeListProcurementProgramsPage.validateSearch,
    staticData: {
        title: foundationInventoryCodeListProcurementProgramsPage.title,
        usageCategory:
            foundationInventoryCodeListProcurementProgramsPage.usageCategory,
    },
});

const foundationInventoryCodeListReasonCodesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryCodeListReasonCodesPage.path,
    component: foundationInventoryCodeListReasonCodesPage.component,
    validateSearch: foundationInventoryCodeListReasonCodesPage.validateSearch,
    staticData: {
        title: foundationInventoryCodeListReasonCodesPage.title,
        usageCategory: foundationInventoryCodeListReasonCodesPage.usageCategory,
    },
});

const foundationInventoryCodeListUnitsOfMeasureRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryCodeListUnitsOfMeasurePage.path,
    component: foundationInventoryCodeListUnitsOfMeasurePage.component,
    validateSearch:
        foundationInventoryCodeListUnitsOfMeasurePage.validateSearch,
    staticData: {
        title: foundationInventoryCodeListUnitsOfMeasurePage.title,
        usageCategory:
            foundationInventoryCodeListUnitsOfMeasurePage.usageCategory,
    },
});

const foundationInventoryDashboardDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryDashboardDashboardPage.path,
    component: foundationInventoryDashboardDashboardPage.component,
    staticData: {
        title: foundationInventoryDashboardDashboardPage.title,
        usageCategory: foundationInventoryDashboardDashboardPage.usageCategory,
    },
});

const foundationInventoryInventoryPeriodInventoryPeriodsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryInventoryPeriodInventoryPeriodsPage.path,
    component: foundationInventoryInventoryPeriodInventoryPeriodsPage.component,
    validateSearch:
        foundationInventoryInventoryPeriodInventoryPeriodsPage.validateSearch,
    staticData: {
        title: foundationInventoryInventoryPeriodInventoryPeriodsPage.title,
        usageCategory:
            foundationInventoryInventoryPeriodInventoryPeriodsPage.usageCategory,
    },
});

const foundationInventoryItemCategoryItemCategoriesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryItemCategoryItemCategoriesPage.path,
    component: foundationInventoryItemCategoryItemCategoriesPage.component,
    validateSearch:
        foundationInventoryItemCategoryItemCategoriesPage.validateSearch,
    staticData: {
        title: foundationInventoryItemCategoryItemCategoriesPage.title,
        usageCategory:
            foundationInventoryItemCategoryItemCategoriesPage.usageCategory,
    },
});

const foundationInventoryItemLedgerItemLedgerEntriesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryItemLedgerItemLedgerEntriesPage.path,
    component: foundationInventoryItemLedgerItemLedgerEntriesPage.component,
    validateSearch:
        foundationInventoryItemLedgerItemLedgerEntriesPage.validateSearch,
    staticData: {
        title: foundationInventoryItemLedgerItemLedgerEntriesPage.title,
        usageCategory:
            foundationInventoryItemLedgerItemLedgerEntriesPage.usageCategory,
    },
});

const foundationInventoryItemUnitItemUnitsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryItemUnitItemUnitsPage.path,
    component: foundationInventoryItemUnitItemUnitsPage.component,
    validateSearch: foundationInventoryItemUnitItemUnitsPage.validateSearch,
    staticData: {
        title: foundationInventoryItemUnitItemUnitsPage.title,
        usageCategory: foundationInventoryItemUnitItemUnitsPage.usageCategory,
    },
});

const foundationInventoryItemItemsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryItemItemsPage.path,
    component: foundationInventoryItemItemsPage.component,
    validateSearch: foundationInventoryItemItemsPage.validateSearch,
    staticData: {
        title: foundationInventoryItemItemsPage.title,
        usageCategory: foundationInventoryItemItemsPage.usageCategory,
    },
});

const foundationInventoryLocationLocationsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryLocationLocationsPage.path,
    component: foundationInventoryLocationLocationsPage.component,
    validateSearch: foundationInventoryLocationLocationsPage.validateSearch,
    staticData: {
        title: foundationInventoryLocationLocationsPage.title,
        usageCategory: foundationInventoryLocationLocationsPage.usageCategory,
    },
});

const foundationInventorySetupInventorySetupRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventorySetupInventorySetupPage.path,
    component: foundationInventorySetupInventorySetupPage.component,
    staticData: {
        title: foundationInventorySetupInventorySetupPage.title,
        usageCategory: foundationInventorySetupInventorySetupPage.usageCategory,
    },
});

const foundationInventoryStockByLocationStockByLocationRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryStockByLocationStockByLocationPage.path,
    component: foundationInventoryStockByLocationStockByLocationPage.component,
    validateSearch:
        foundationInventoryStockByLocationStockByLocationPage.validateSearch,
    staticData: {
        title: foundationInventoryStockByLocationStockByLocationPage.title,
        usageCategory:
            foundationInventoryStockByLocationStockByLocationPage.usageCategory,
    },
});

const foundationInventoryStockCountStockCountsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryStockCountStockCountsPage.path,
    component: foundationInventoryStockCountStockCountsPage.component,
    validateSearch: foundationInventoryStockCountStockCountsPage.validateSearch,
    staticData: {
        title: foundationInventoryStockCountStockCountsPage.title,
        usageCategory:
            foundationInventoryStockCountStockCountsPage.usageCategory,
    },
});

const foundationInventoryTrackingCodeItemTrackingCodesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryTrackingCodeItemTrackingCodesPage.path,
    component: foundationInventoryTrackingCodeItemTrackingCodesPage.component,
    validateSearch:
        foundationInventoryTrackingCodeItemTrackingCodesPage.validateSearch,
    staticData: {
        title: foundationInventoryTrackingCodeItemTrackingCodesPage.title,
        usageCategory:
            foundationInventoryTrackingCodeItemTrackingCodesPage.usageCategory,
    },
});

const foundationInventoryTransferTransferOrdersRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryTransferTransferOrdersPage.path,
    component: foundationInventoryTransferTransferOrdersPage.component,
    validateSearch:
        foundationInventoryTransferTransferOrdersPage.validateSearch,
    staticData: {
        title: foundationInventoryTransferTransferOrdersPage.title,
        usageCategory:
            foundationInventoryTransferTransferOrdersPage.usageCategory,
    },
});

const foundationInventoryTransferTransferReceiptsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryTransferTransferReceiptsPage.path,
    component: foundationInventoryTransferTransferReceiptsPage.component,
    validateSearch:
        foundationInventoryTransferTransferReceiptsPage.validateSearch,
    staticData: {
        title: foundationInventoryTransferTransferReceiptsPage.title,
        usageCategory:
            foundationInventoryTransferTransferReceiptsPage.usageCategory,
    },
});

const foundationInventoryTransferTransferShipmentsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationInventoryTransferTransferShipmentsPage.path,
    component: foundationInventoryTransferTransferShipmentsPage.component,
    validateSearch:
        foundationInventoryTransferTransferShipmentsPage.validateSearch,
    staticData: {
        title: foundationInventoryTransferTransferShipmentsPage.title,
        usageCategory:
            foundationInventoryTransferTransferShipmentsPage.usageCategory,
    },
});

const foundationInventoryWarehouseEmployeeWarehouseEmployeesRoute = createRoute(
    {
        getParentRoute: () => appLayoutRoute,
        path: foundationInventoryWarehouseEmployeeWarehouseEmployeesPage.path,
        component:
            foundationInventoryWarehouseEmployeeWarehouseEmployeesPage.component,
        validateSearch:
            foundationInventoryWarehouseEmployeeWarehouseEmployeesPage.validateSearch,
        staticData: {
            title: foundationInventoryWarehouseEmployeeWarehouseEmployeesPage.title,
            usageCategory:
                foundationInventoryWarehouseEmployeeWarehouseEmployeesPage.usageCategory,
        },
    },
);

const foundationNumberSequenceNumberSequencesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationNumberSequenceNumberSequencesPage.path,
    component: foundationNumberSequenceNumberSequencesPage.component,
    validateSearch: foundationNumberSequenceNumberSequencesPage.validateSearch,
    staticData: {
        title: foundationNumberSequenceNumberSequencesPage.title,
        usageCategory:
            foundationNumberSequenceNumberSequencesPage.usageCategory,
    },
});

const foundationPricingChargeComponentChargeComponentsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPricingChargeComponentChargeComponentsPage.path,
    component: foundationPricingChargeComponentChargeComponentsPage.component,
    validateSearch:
        foundationPricingChargeComponentChargeComponentsPage.validateSearch,
    staticData: {
        title: foundationPricingChargeComponentChargeComponentsPage.title,
        usageCategory:
            foundationPricingChargeComponentChargeComponentsPage.usageCategory,
    },
});

const foundationPricingPriceGroupPriceGroupsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPricingPriceGroupPriceGroupsPage.path,
    component: foundationPricingPriceGroupPriceGroupsPage.component,
    validateSearch: foundationPricingPriceGroupPriceGroupsPage.validateSearch,
    staticData: {
        title: foundationPricingPriceGroupPriceGroupsPage.title,
        usageCategory: foundationPricingPriceGroupPriceGroupsPage.usageCategory,
    },
});

const foundationPurchasingDashboardDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingDashboardDashboardPage.path,
    component: foundationPurchasingDashboardDashboardPage.component,
    staticData: {
        title: foundationPurchasingDashboardDashboardPage.title,
        usageCategory: foundationPurchasingDashboardDashboardPage.usageCategory,
    },
});

const foundationPurchasingPaymentTermsPaymentTermsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingPaymentTermsPaymentTermsPage.path,
    component: foundationPurchasingPaymentTermsPaymentTermsPage.component,
    validateSearch:
        foundationPurchasingPaymentTermsPaymentTermsPage.validateSearch,
    staticData: {
        title: foundationPurchasingPaymentTermsPaymentTermsPage.title,
        usageCategory:
            foundationPurchasingPaymentTermsPaymentTermsPage.usageCategory,
    },
});

const foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosRoute =
    createRoute({
        getParentRoute: () => appLayoutRoute,
        path: foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage.path,
        component:
            foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage.component,
        validateSearch:
            foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage.validateSearch,
        staticData: {
            title: foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage.title,
            usageCategory:
                foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage.usageCategory,
        },
    });

const foundationPurchasingPurchaseInvoicePurchaseInvoicesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingPurchaseInvoicePurchaseInvoicesPage.path,
    component:
        foundationPurchasingPurchaseInvoicePurchaseInvoicesPage.component,
    validateSearch:
        foundationPurchasingPurchaseInvoicePurchaseInvoicesPage.validateSearch,
    staticData: {
        title: foundationPurchasingPurchaseInvoicePurchaseInvoicesPage.title,
        usageCategory:
            foundationPurchasingPurchaseInvoicePurchaseInvoicesPage.usageCategory,
    },
});

const foundationPurchasingPurchaseOrderPurchaseOrdersRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingPurchaseOrderPurchaseOrdersPage.path,
    component: foundationPurchasingPurchaseOrderPurchaseOrdersPage.component,
    validateSearch:
        foundationPurchasingPurchaseOrderPurchaseOrdersPage.validateSearch,
    staticData: {
        title: foundationPurchasingPurchaseOrderPurchaseOrdersPage.title,
        usageCategory:
            foundationPurchasingPurchaseOrderPurchaseOrdersPage.usageCategory,
    },
});

const foundationPurchasingReceiptReceiptsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingReceiptReceiptsPage.path,
    component: foundationPurchasingReceiptReceiptsPage.component,
    validateSearch: foundationPurchasingReceiptReceiptsPage.validateSearch,
    staticData: {
        title: foundationPurchasingReceiptReceiptsPage.title,
        usageCategory: foundationPurchasingReceiptReceiptsPage.usageCategory,
    },
});

const foundationPurchasingRequisitionRequisitionsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingRequisitionRequisitionsPage.path,
    component: foundationPurchasingRequisitionRequisitionsPage.component,
    validateSearch:
        foundationPurchasingRequisitionRequisitionsPage.validateSearch,
    staticData: {
        title: foundationPurchasingRequisitionRequisitionsPage.title,
        usageCategory:
            foundationPurchasingRequisitionRequisitionsPage.usageCategory,
    },
});

const foundationPurchasingVendorLedgerVendorLedgerRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingVendorLedgerVendorLedgerPage.path,
    component: foundationPurchasingVendorLedgerVendorLedgerPage.component,
    validateSearch:
        foundationPurchasingVendorLedgerVendorLedgerPage.validateSearch,
    staticData: {
        title: foundationPurchasingVendorLedgerVendorLedgerPage.title,
        usageCategory:
            foundationPurchasingVendorLedgerVendorLedgerPage.usageCategory,
    },
});

const foundationPurchasingVendorPaymentVendorPaymentsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingVendorPaymentVendorPaymentsPage.path,
    component: foundationPurchasingVendorPaymentVendorPaymentsPage.component,
    validateSearch:
        foundationPurchasingVendorPaymentVendorPaymentsPage.validateSearch,
    staticData: {
        title: foundationPurchasingVendorPaymentVendorPaymentsPage.title,
        usageCategory:
            foundationPurchasingVendorPaymentVendorPaymentsPage.usageCategory,
    },
});

const foundationPurchasingVendorVendorsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationPurchasingVendorVendorsPage.path,
    component: foundationPurchasingVendorVendorsPage.component,
    validateSearch: foundationPurchasingVendorVendorsPage.validateSearch,
    staticData: {
        title: foundationPurchasingVendorVendorsPage.title,
        usageCategory: foundationPurchasingVendorVendorsPage.usageCategory,
    },
});

const foundationSatusehatDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationSatusehatDashboardPage.path,
    component: foundationSatusehatDashboardPage.component,
    staticData: {
        title: foundationSatusehatDashboardPage.title,
        usageCategory: foundationSatusehatDashboardPage.usageCategory,
    },
});

const foundationSatusehatEncountersRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationSatusehatEncountersPage.path,
    component: foundationSatusehatEncountersPage.component,
    validateSearch: foundationSatusehatEncountersPage.validateSearch,
    staticData: {
        title: foundationSatusehatEncountersPage.title,
        usageCategory: foundationSatusehatEncountersPage.usageCategory,
    },
});

const foundationSatusehatSettingsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: foundationSatusehatSettingsPage.path,
    component: foundationSatusehatSettingsPage.component,
    validateSearch: foundationSatusehatSettingsPage.validateSearch,
    staticData: {
        title: foundationSatusehatSettingsPage.title,
        usageCategory: foundationSatusehatSettingsPage.usageCategory,
    },
});

const platformAccessAccessRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformAccessAccessPage.path,
    component: platformAccessAccessPage.component,
    validateSearch: platformAccessAccessPage.validateSearch,
    staticData: {
        title: platformAccessAccessPage.title,
        usageCategory: platformAccessAccessPage.usageCategory,
    },
});

const platformAccessRolesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformAccessRolesPage.path,
    component: platformAccessRolesPage.component,
    validateSearch: platformAccessRolesPage.validateSearch,
    staticData: {
        title: platformAccessRolesPage.title,
        usageCategory: platformAccessRolesPage.usageCategory,
    },
});

const platformAccessSecurityConfigurationRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformAccessSecurityConfigurationPage.path,
    component: platformAccessSecurityConfigurationPage.component,
    validateSearch: platformAccessSecurityConfigurationPage.validateSearch,
    staticData: {
        title: platformAccessSecurityConfigurationPage.title,
        usageCategory: platformAccessSecurityConfigurationPage.usageCategory,
    },
});

const platformAddressBookDuplicateSettingsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformAddressBookDuplicateSettingsPage.path,
    component: platformAddressBookDuplicateSettingsPage.component,
    staticData: {
        title: platformAddressBookDuplicateSettingsPage.title,
        usageCategory: platformAddressBookDuplicateSettingsPage.usageCategory,
    },
});

const platformAddressBookGlobalAddressBookRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformAddressBookGlobalAddressBookPage.path,
    component: platformAddressBookGlobalAddressBookPage.component,
    validateSearch: platformAddressBookGlobalAddressBookPage.validateSearch,
    staticData: {
        title: platformAddressBookGlobalAddressBookPage.title,
        usageCategory: platformAddressBookGlobalAddressBookPage.usageCategory,
    },
});

const platformAddressBookOccupationsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformAddressBookOccupationsPage.path,
    component: platformAddressBookOccupationsPage.component,
    validateSearch: platformAddressBookOccupationsPage.validateSearch,
    staticData: {
        title: platformAddressBookOccupationsPage.title,
        usageCategory: platformAddressBookOccupationsPage.usageCategory,
    },
});

const platformDashboardDashboardRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformDashboardDashboardPage.path,
    component: platformDashboardDashboardPage.component,
    staticData: {
        title: platformDashboardDashboardPage.title,
        usageCategory: platformDashboardDashboardPage.usageCategory,
    },
});

const platformDataSharingDataSharingRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformDataSharingDataSharingPage.path,
    component: platformDataSharingDataSharingPage.component,
    validateSearch: platformDataSharingDataSharingPage.validateSearch,
    staticData: {
        title: platformDataSharingDataSharingPage.title,
        usageCategory: platformDataSharingDataSharingPage.usageCategory,
    },
});

const platformGeographyAddressSetupRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformGeographyAddressSetupPage.path,
    component: platformGeographyAddressSetupPage.component,
    validateSearch: platformGeographyAddressSetupPage.validateSearch,
    staticData: {
        title: platformGeographyAddressSetupPage.title,
        usageCategory: platformGeographyAddressSetupPage.usageCategory,
    },
});

const platformIdentityPreferencesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformIdentityPreferencesPage.path,
    component: platformIdentityPreferencesPage.component,
    staticData: {
        title: platformIdentityPreferencesPage.title,
        usageCategory: platformIdentityPreferencesPage.usageCategory,
    },
});

const platformIdentityProfileRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformIdentityProfilePage.path,
    component: platformIdentityProfilePage.component,
    validateSearch: platformIdentityProfilePage.validateSearch,
    staticData: {
        title: platformIdentityProfilePage.title,
        usageCategory: platformIdentityProfilePage.usageCategory,
    },
});

const platformOrganizationHierarchiesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformOrganizationHierarchiesPage.path,
    component: platformOrganizationHierarchiesPage.component,
    validateSearch: platformOrganizationHierarchiesPage.validateSearch,
    staticData: {
        title: platformOrganizationHierarchiesPage.title,
        usageCategory: platformOrganizationHierarchiesPage.usageCategory,
    },
});

const platformOrganizationLegalEntitiesRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformOrganizationLegalEntitiesPage.path,
    component: platformOrganizationLegalEntitiesPage.component,
    validateSearch: platformOrganizationLegalEntitiesPage.validateSearch,
    staticData: {
        title: platformOrganizationLegalEntitiesPage.title,
        usageCategory: platformOrganizationLegalEntitiesPage.usageCategory,
    },
});

const platformOrganizationOperatingUnitsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformOrganizationOperatingUnitsPage.path,
    component: platformOrganizationOperatingUnitsPage.component,
    validateSearch: platformOrganizationOperatingUnitsPage.validateSearch,
    staticData: {
        title: platformOrganizationOperatingUnitsPage.title,
        usageCategory: platformOrganizationOperatingUnitsPage.usageCategory,
    },
});

const platformReportingLetterheadsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformReportingLetterheadsPage.path,
    component: platformReportingLetterheadsPage.component,
    staticData: {
        title: platformReportingLetterheadsPage.title,
        usageCategory: platformReportingLetterheadsPage.usageCategory,
    },
});

const platformReportingReportLayoutsRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformReportingReportLayoutsPage.path,
    component: platformReportingReportLayoutsPage.component,
    staticData: {
        title: platformReportingReportLayoutsPage.title,
        usageCategory: platformReportingReportLayoutsPage.usageCategory,
    },
});

const platformShellHomeRoute = createRoute({
    getParentRoute: () => appLayoutRoute,
    path: platformShellHomePage.path,
    component: platformShellHomePage.component,
    staticData: {
        title: platformShellHomePage.title,
        usageCategory: platformShellHomePage.usageCategory,
    },
});

const platformShellLoginRoute = createRoute({
    getParentRoute: () => authLayoutRoute,
    path: platformShellLoginPage.path,
    component: platformShellLoginPage.component,
    validateSearch: platformShellLoginPage.validateSearch,
    staticData: {
        title: platformShellLoginPage.title,
        usageCategory: platformShellLoginPage.usageCategory,
    },
});

const routeTree = rootRoute.addChildren([
    appLayoutRoute.addChildren([
        modulesHealthcareSrcClinicalClusterClustersRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceBenefitLimitCategoriesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceCareClassesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceChronicDiseasesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisCasesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceDiagnosisTypesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceDischargeConditionsRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceDischargeStatusesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceDosageFormsRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceMedicationRoutesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceOperationCategoriesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferencePrognosesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceSupportingDevicesRoute,
        modulesHealthcareSrcClinicalDiagnosisReferenceUsageInstructionsRoute,
        modulesHealthcareSrcClinicalDrugDrugsRoute,
        modulesHealthcareSrcClinicalIcd10Icd10Route,
        modulesHealthcareSrcClinicalLifeCycleLifeCyclesRoute,
        modulesHealthcareSrcClinicalProcedureCategoryProcedureCategoriesRoute,
        modulesHealthcareSrcClinicalProcedureGroupProcedureGroupsRoute,
        modulesHealthcareSrcClinicalProcedureProceduresRoute,
        modulesHealthcareSrcClinicalVaccineVaccinesRoute,
        modulesHealthcareSrcCoverageGuarantorGuarantorsRoute,
        modulesHealthcareSrcCoveragePatientTypePatientTypesRoute,
        modulesHealthcareSrcDashboardDashboardRoute,
        modulesHealthcareSrcExaminationQueueExaminationLegacyRedirectRoute,
        modulesHealthcareSrcExaminationQueueExaminationRedirectRoute,
        modulesHealthcareSrcExaminationQueueExaminationRoute,
        modulesHealthcareSrcExaminationQueueQueueRoute,
        modulesHealthcareSrcLaboratoryOrderLabOrderRoute,
        modulesHealthcareSrcLaboratoryOrderLabOrdersRoute,
        modulesHealthcareSrcLaboratoryPackageLabPackagesRoute,
        modulesHealthcareSrcLaboratoryParameterLabParametersRoute,
        modulesHealthcareSrcPatientPatientPatientsRoute,
        modulesHealthcareSrcPractitionerPractitionerPractitionersRoute,
        modulesHealthcareSrcPractitionerProfessionProfessionsRoute,
        modulesHealthcareSrcPractitionerSpecialtySpecialtiesRoute,
        modulesHealthcareSrcRegistrationVisitVisitNewRoute,
        modulesHealthcareSrcRegistrationVisitVisitRoute,
        modulesHealthcareSrcRegistrationVisitVisitsRoute,
        modulesHealthcareSrcServicePracticeSchedulePracticeSchedulesRoute,
        modulesHealthcareSrcServicePracticeSchedulePracticeSessionsRoute,
        modulesHealthcareSrcServicePracticeScheduleScheduleParametersRoute,
        modulesHealthcareSrcServicePracticeScheduleScheduleTemplatesRoute,
        modulesHealthcareSrcServiceRoomRoomsRoute,
        modulesHealthcareSrcServiceSectionSectionsRoute,
        modulesPharmacySrcDashboardDashboardRoute,
        modulesPharmacySrcDispensingDispensingFeeDispensingFeesRoute,
        modulesPharmacySrcDispensingOtcSaleLocationOtcSaleLocationsRoute,
        modulesPharmacySrcDispensingOtcSaleOtcSaleRoute,
        modulesPharmacySrcDispensingOtcSaleOtcSalesRoute,
        modulesPharmacySrcDispensingPrescriptionPrescriptionsRoute,
        modulesPharmacySrcDispensingServiceLocationServiceLocationsRoute,
        modulesPharmacySrcDrugDrugClassDrugClassesRoute,
        modulesPharmacySrcDrugDrugPriceDrugPricesRoute,
        modulesPharmacySrcDrugDrugDrugsRoute,
        modulesPharmacySrcDrugGradingGroupGradingGroupsRoute,
        foundationBankBankAccountBankAccountsRoute,
        foundationBillingClerkClerkRoute,
        foundationBillingClerkClerksRoute,
        foundationBillingDashboardDashboardRoute,
        foundationBillingDiscountDiscountsRoute,
        foundationBillingInvoicePaymentRoute,
        foundationBillingInvoicePaymentsRoute,
        foundationBillingMerchantMerchantsRoute,
        foundationBillingPaymentMethodPaymentMethodsRoute,
        foundationBillingReceivablePaymentReceivablePaymentsRoute,
        foundationBillingSetupBillingSetupRoute,
        foundationCalendarCalendarsRoute,
        foundationCalendarWorkingTimeTemplatesRoute,
        foundationCurrencyCurrenciesRoute,
        foundationCurrencyExchangeRatesRoute,
        foundationInventoryAdjustmentAdjustmentsRoute,
        foundationInventoryCodeListFundingSourcesRoute,
        foundationInventoryCodeListProcurementProgramsRoute,
        foundationInventoryCodeListReasonCodesRoute,
        foundationInventoryCodeListUnitsOfMeasureRoute,
        foundationInventoryDashboardDashboardRoute,
        foundationInventoryInventoryPeriodInventoryPeriodsRoute,
        foundationInventoryItemCategoryItemCategoriesRoute,
        foundationInventoryItemLedgerItemLedgerEntriesRoute,
        foundationInventoryItemUnitItemUnitsRoute,
        foundationInventoryItemItemsRoute,
        foundationInventoryLocationLocationsRoute,
        foundationInventorySetupInventorySetupRoute,
        foundationInventoryStockByLocationStockByLocationRoute,
        foundationInventoryStockCountStockCountsRoute,
        foundationInventoryTrackingCodeItemTrackingCodesRoute,
        foundationInventoryTransferTransferOrdersRoute,
        foundationInventoryTransferTransferReceiptsRoute,
        foundationInventoryTransferTransferShipmentsRoute,
        foundationInventoryWarehouseEmployeeWarehouseEmployeesRoute,
        foundationNumberSequenceNumberSequencesRoute,
        foundationPricingChargeComponentChargeComponentsRoute,
        foundationPricingPriceGroupPriceGroupsRoute,
        foundationPurchasingDashboardDashboardRoute,
        foundationPurchasingPaymentTermsPaymentTermsRoute,
        foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosRoute,
        foundationPurchasingPurchaseInvoicePurchaseInvoicesRoute,
        foundationPurchasingPurchaseOrderPurchaseOrdersRoute,
        foundationPurchasingReceiptReceiptsRoute,
        foundationPurchasingRequisitionRequisitionsRoute,
        foundationPurchasingVendorLedgerVendorLedgerRoute,
        foundationPurchasingVendorPaymentVendorPaymentsRoute,
        foundationPurchasingVendorVendorsRoute,
        foundationSatusehatDashboardRoute,
        foundationSatusehatEncountersRoute,
        foundationSatusehatSettingsRoute,
        platformAccessAccessRoute,
        platformAccessRolesRoute,
        platformAccessSecurityConfigurationRoute,
        platformAddressBookDuplicateSettingsRoute,
        platformAddressBookGlobalAddressBookRoute,
        platformAddressBookOccupationsRoute,
        platformDashboardDashboardRoute,
        platformDataSharingDataSharingRoute,
        platformGeographyAddressSetupRoute,
        platformIdentityPreferencesRoute,
        platformIdentityProfileRoute,
        platformOrganizationHierarchiesRoute,
        platformOrganizationLegalEntitiesRoute,
        platformOrganizationOperatingUnitsRoute,
        platformReportingLetterheadsRoute,
        platformReportingReportLayoutsRoute,
        platformShellHomeRoute,
    ]),
    authLayoutRoute.addChildren([platformShellLoginRoute]),
    previousPathRoute(
        '/healthcare/guarantors',
        modulesHealthcareSrcCoverageGuarantorGuarantorsPage.path,
    ),
    previousPathRoute(
        '/healthcare/patient-types',
        modulesHealthcareSrcCoveragePatientTypePatientTypesPage.path,
    ),
    previousPathRoute(
        '/healthcare/patients',
        modulesHealthcareSrcPatientPatientPatientsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/adjustments',
        foundationInventoryAdjustmentAdjustmentsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/funding-sources',
        foundationInventoryCodeListFundingSourcesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/procurement-programs',
        foundationInventoryCodeListProcurementProgramsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/reason-codes',
        foundationInventoryCodeListReasonCodesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/units-of-measure',
        foundationInventoryCodeListUnitsOfMeasurePage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/periods',
        foundationInventoryInventoryPeriodInventoryPeriodsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/item-categories',
        foundationInventoryItemCategoryItemCategoriesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/item-ledger-entries',
        foundationInventoryItemLedgerItemLedgerEntriesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/item-units',
        foundationInventoryItemUnitItemUnitsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/items',
        foundationInventoryItemItemsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/locations',
        foundationInventoryLocationLocationsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/setup',
        foundationInventorySetupInventorySetupPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/stock-by-location',
        foundationInventoryStockByLocationStockByLocationPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/stock-counts',
        foundationInventoryStockCountStockCountsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/item-tracking-codes',
        foundationInventoryTrackingCodeItemTrackingCodesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/transfer-orders',
        foundationInventoryTransferTransferOrdersPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/transfer-receipts',
        foundationInventoryTransferTransferReceiptsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/transfer-shipments',
        foundationInventoryTransferTransferShipmentsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/inventory/warehouse-employees',
        foundationInventoryWarehouseEmployeeWarehouseEmployeesPage.path,
    ),
    previousPathRoute(
        '/settings/number-sequences',
        foundationNumberSequenceNumberSequencesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/payment-terms',
        foundationPurchasingPaymentTermsPaymentTermsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/credit-memos',
        foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/invoices',
        foundationPurchasingPurchaseInvoicePurchaseInvoicesPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/orders',
        foundationPurchasingPurchaseOrderPurchaseOrdersPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/receipts',
        foundationPurchasingReceiptReceiptsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/requisitions',
        foundationPurchasingRequisitionRequisitionsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/vendor-ledger',
        foundationPurchasingVendorLedgerVendorLedgerPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/vendor-payments',
        foundationPurchasingVendorPaymentVendorPaymentsPage.path,
    ),
    previousPathRoute(
        '/sysadmin/purchasing/vendors',
        foundationPurchasingVendorVendorsPage.path,
    ),
    previousPathRoute(
        '/purchasing/vendors',
        foundationPurchasingVendorVendorsPage.path,
    ),
    previousPathRoute('/settings/access', platformAccessAccessPage.path),
    previousPathRoute('/settings/roles', platformAccessRolesPage.path),
    previousPathRoute(
        '/settings/security-configuration',
        platformAccessSecurityConfigurationPage.path,
    ),
    previousPathRoute(
        '/settings/party-duplicate-check',
        platformAddressBookDuplicateSettingsPage.path,
    ),
    previousPathRoute(
        '/settings/global-address-book',
        platformAddressBookGlobalAddressBookPage.path,
    ),
    previousPathRoute(
        '/settings/occupations',
        platformAddressBookOccupationsPage.path,
    ),
    previousPathRoute(
        '/healthcare/sharing-policies',
        platformDataSharingDataSharingPage.path,
    ),
    previousPathRoute(
        '/healthcare/patient/sharing-policies',
        platformDataSharingDataSharingPage.path,
    ),
    previousPathRoute(
        '/settings/address-setup',
        platformGeographyAddressSetupPage.path,
    ),
    previousPathRoute(
        '/settings/organization-hierarchies',
        platformOrganizationHierarchiesPage.path,
    ),
    previousPathRoute(
        '/settings/legal-entities',
        platformOrganizationLegalEntitiesPage.path,
    ),
    previousPathRoute(
        '/settings/operating-units',
        platformOrganizationOperatingUnitsPage.path,
    ),
    previousPathRoute('/dashboard', platformShellHomePage.path),
]);

const router = createRouter({ ...routerOptions, routeTree });

declare module '@tanstack/react-router' {
    interface Register {
        router: typeof router;
    }
}

const recordPages = {
    'core.inventory-location':
        foundationInventoryWarehouseEmployeeWarehouseEmployeesRecord,
    'core.payment': foundationBillingInvoicePaymentRecord,
    'core.purchase-credit-memo':
        foundationPurchasingPurchaseCreditMemoPurchaseCreditMemosRecord,
    'core.purchase-invoice':
        foundationPurchasingPurchaseInvoicePurchaseInvoicesRecord,
    'core.purchase-order':
        foundationPurchasingPurchaseOrderPurchaseOrdersRecord,
    'core.purchase-receipt': foundationPurchasingReceiptReceiptsRecord,
    'core.vendor-payment':
        foundationPurchasingVendorPaymentVendorPaymentsRecord,
} satisfies RecordPages;

startClient(router, recordPages);
