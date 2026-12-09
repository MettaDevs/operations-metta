import {
    onBeforePayment,
    onPaymentHolds,
} from '@core/foundation/billing/index.ts';
import { onEvent } from '@core/platform/events/index.ts';
export {
    authorizeSatusehatIdentity,
    authorizeSatusehatLocation,
    mapSatusehatDischarge,
    readSatusehatIdentity,
    readSatusehatVisit,
    satusehatHealthcareWorkspace,
} from './registration/visit/visit.satusehat.ts';
export { readSatusehatPrescriptions } from './examination/medical-record/prescription.satusehat.ts';
export { readSatusehatAllergies } from './examination/medical-record/medical-record.allergies.satusehat.ts';
export { readSatusehatCarePlans } from './examination/medical-record/medical-record.care-plan.satusehat.ts';
export { readSatusehatProcedures } from './examination/medical-record/medical-record.procedures.satusehat.ts';
export { readSatusehatClinicalHistory } from './registration/visit/visit.clinical-history.satusehat.ts';
export { readSatusehatLab } from './laboratory/order/lab-order.satusehat.ts';
export {
    readSatusehatImmunizations,
    type ReadSatusehatImmunizations,
} from './examination/immunization/immunization.satusehat.ts';
export { readSatusehatKia } from './examination/kia/kia.satusehat.ts';
import { clusterRoutes } from './clinical/cluster/cluster.routes.ts';
import { diagnosisReferenceRoutes } from './clinical/diagnosis-reference/diagnosis-reference.routes.ts';
import { drugRoutes } from './clinical/drug/drug.routes.ts';
import { icd10Routes } from './clinical/icd10/icd10.routes.ts';
import { lifeCycleRoutes } from './clinical/life-cycle/life-cycle.routes.ts';
import { procedureCategoryRoutes } from './clinical/procedure-category/procedure-category.routes.ts';
import { procedureGroupRoutes } from './clinical/procedure-group/procedure-group.routes.ts';
import { procedureRoutes } from './clinical/procedure/procedure.routes.ts';
import { snomedRoutes } from './clinical/snomed/snomed.routes.ts';
import { vaccineRoutes } from './clinical/vaccine/vaccine.routes.ts';
import { cpptRoutes } from './examination/cppt/cppt.routes.ts';
import { immunizationRoutes } from './examination/immunization/immunization.routes.ts';
import { kiaRoutes } from './examination/kia/kia.routes.ts';
import { sidebarRoutes } from './examination/sidebar/sidebar.routes.ts';
import { dischargeRoutes } from './examination/discharge/discharge.routes.ts';
import {
    prescriptionCancelled,
    prescriptionDispensed,
    prescriptionReviewed,
    receiveCancellation,
    receiveDispensing,
    receivePrescriptionReview,
    receiveReturn,
    returnPosted,
    returnReversed,
} from './examination/medical-record/dispensing.events.ts';
import { medicalRecordRoutes } from './examination/medical-record/medical-record.routes.ts';
import { examinationQueueRoutes } from './examination/queue/queue.routes.ts';
import {
    waitingLabOrderHolds,
    waitingLabOrderRefusal,
} from './laboratory/order/lab-order.charges.ts';
import { labOrderRoutes } from './laboratory/order/lab-order.routes.ts';
import { labPackageRoutes } from './laboratory/package/lab-package.routes.ts';
import { labParameterRoutes } from './laboratory/parameter/lab-parameter.routes.ts';
import { guarantorRoutes } from './coverage/guarantor/guarantor.routes.ts';
import { patientTypeRoutes } from './coverage/patient-type/patient-type.routes.ts';
import { patientDocumentRoutes } from './patient/document/patient-document.routes.ts';
import { patientRoutes } from './patient/patient/patient.routes.ts';
import { practitionerRoutes } from './practitioner/practitioner/practitioner.routes.ts';
import { professionRoutes } from './practitioner/profession/profession.routes.ts';
import { specialtyRoutes } from './practitioner/specialty/specialty.routes.ts';
import { visitRoutes } from './registration/visit/visit.routes.ts';
import { practiceScheduleRoutes } from './service/practice-schedule/practice-schedule.routes.ts';
import { roomRoutes } from './service/room/room.routes.ts';
import { sectionRoutes } from './service/section/section.routes.ts';
import { moduleId } from './module.ts';
export { healthcareMcpTools } from './mcp/healthcare.mcp.ts';

export function healthcareRoutes() {
    return {
        ...patientRoutes(),
        ...patientDocumentRoutes(),
        ...patientTypeRoutes(),
        ...guarantorRoutes(),
        ...practitionerRoutes(),
        ...professionRoutes(),
        ...specialtyRoutes(),
        ...sectionRoutes(),
        ...roomRoutes(),
        ...practiceScheduleRoutes(),
        ...clusterRoutes(),
        ...lifeCycleRoutes(),
        ...icd10Routes(),
        ...procedureRoutes(),
        ...procedureCategoryRoutes(),
        ...procedureGroupRoutes(),
        ...drugRoutes(),
        ...diagnosisReferenceRoutes(),
        ...snomedRoutes(),
        ...vaccineRoutes(),
        ...visitRoutes(),
        ...examinationQueueRoutes(),
        ...medicalRecordRoutes(),
        ...immunizationRoutes(),
        ...kiaRoutes(),
        ...dischargeRoutes(),
        ...cpptRoutes(),
        ...sidebarRoutes(),
        ...labParameterRoutes(),
        ...labPackageRoutes(),
        ...labOrderRoutes(),
    };
}

let registered = false;

// Dipanggil src/main.ts dan src/worker.ts. Proses yang tidak memanggilnya tidak mengantar penyerahan dan retur obat ke
// E-Resep.
export function registerHealthcareEventHandlers(): void {
    if (registered) return;
    registered = true;
    onEvent(prescriptionDispensed, moduleId, receiveDispensing);
    onEvent(returnPosted, moduleId, receiveReturn);
    onEvent(returnReversed, moduleId, receiveReturn);
    onEvent(prescriptionCancelled, moduleId, receiveCancellation);
    onEvent(prescriptionReviewed, moduleId, receivePrescriptionReview);
    onBeforePayment(moduleId, waitingLabOrderRefusal);
    onPaymentHolds(moduleId, waitingLabOrderHolds);
}

export { cpptEntryReport } from './examination/cppt/cppt.report.ts';
export { cpptHistoryReport } from './examination/cppt/cppt-history.report.ts';
