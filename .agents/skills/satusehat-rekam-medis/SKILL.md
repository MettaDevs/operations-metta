---
name: satusehat-rekam-medis
description: Pemetaan lengkap field halaman Rekam Medis Rawat Jalan (`operations-metta`) ke resource FHIR R4 SATUSEHAT, format payload, serta standar terminologi (SNOMED CT, ICD-10, ICD-9-CM, LOINC, KFA, UCUM). Pakai saat menyusun, memvalidasi, atau mengisi data Rekam Medis yang akan dikirim ke SATUSEHAT.
---

# Pemetaan Rekam Medis Rawat Jalan ke SATUSEHAT (FHIR R4)

Acuan resmi internal:
- `docs/dev/satusehat/payload/matriks-rawat-jalan.md`
- `docs/dev/satusehat/terminologi/indeks-terminologi-field.md`
- `modules/healthcare/database/migrations/0048_vital_sign_codes.sql` & `0053_satusehat_master_codes.sql`

## 1. Field Rekam Medis yang Dikirim ke SATUSEHAT

| Bagian Layar / Tabel Metta | Resource FHIR R4 | Terminologi Wajib | Format & Catatan Penting |
| --- | --- | --- | --- |
| **Registrasi & Poli** (`sim_tr_registrasi`, `sim_tr_registrasi_tujuan`) | `Encounter` | HL7 `ActCode` (`AMB`), `discharge-disposition`, `Kemenkes` | `POST /Encounter` saat daftar, `PUT /Encounter/{id}` saat selesai. `status`: `arrived` → `in-progress` → `finished` / `cancelled`. Waktu dalam ISO-8601 UTC (`period.start`, `period.end`). |
| **Keluhan Utama & Riwayat Penyakit** (`sim_tr_pemeriksaan.keluhan_utama`, `sim_tr_pemeriksaan_riwayat_penyakit`) | `Condition` | **SNOMED CT** (`http://snomed.info/sct`) | `category`: `problem-list-item`. Keluhan utama memakai ECL `< 404684003 \|Clinical finding (finding)\|`. Teks bebas tetap perlu kode SNOMED CT padanan saat dikirim. |
| **Alergi Pasien** (`sim_m_pasien_alergi`) | `AllergyIntolerance` | **SNOMED CT**, **KFA**, HL7 | `code` alergen memakai SNOMED CT atau KFA (obat); `reaction[].manifestation[]` memakai SNOMED CT. Hanya dikirim jika alergi tercatat (atau sesuai aturan Playbook untuk "tidak ada alergi"). |
| **Tanda Vital & Pemeriksaan Fisik** (`sim_tr_pemeriksaan_fisik`) | `Observation` | **LOINC** (`http://loinc.org`), **UCUM**, **SNOMED CT** | Angka vital (`sistole`, `diastole`, `nafas`, `detak_nadi`, `suhu`) memakai LOINC + satuan UCUM (lihat migration `0048`). Nilai kategorik (mis. kesadaran, temuan fisik) memakai SNOMED CT. |
| **Diagnosa** (`sim_tr_pemeriksaan_diagnosa` → `sim_m_icd10`) | `Condition` | **ICD-10** (`http://hl7.org/fhir/sid/icd-10`) + **SNOMED CT** | Satu resource `Condition` per diagnosa; direferensikan ke `Encounter.diagnosis[].condition` beserta `rank` dan `use` (utama vs penyerta). |
| **Tindakan Medis** (`sim_tr_pemeriksaan_tindakan` → `sim_m_tindakan`) | `Procedure` | **ICD-9-CM** (`http://hl7.org/fhir/sid/icd-9-cm`), **SNOMED CT** | `Procedure.code` memakai ICD-9-CM (kolom `sim_m_tindakan.kode_icd9cm`) dan/atau SNOMED CT; `bodySite` & `outcome` memakai SNOMED CT. |
| **Edukasi** (`sim_tr_pemeriksaan_lainnya.edukasi`) | `Procedure` (dan section `34895-3` di `Composition`) | **SNOMED CT** | Dikirim sebagai `Procedure` edukasi (kode kategori/tindakan edukasi SNOMED CT) + catatan teks, lalu dirujuk di `Composition` section `34895-3` (*Education*). |
| **Askep, Rencana & Instruksi Tindak Lanjut** (`nursing_care_description`, `nursing_actions`, `plan`, `kontrol_ulang`, `rujuk_eksternal_*`) | `CarePlan`, `ClinicalImpression`, `ServiceRequest` | **SNOMED CT**, **LOINC**, **ICD-10** | Rencana rawat/askep & tindak lanjut masuk `CarePlan` (`status`, `intent`, `category`, `description`, `activity`) dan `ServiceRequest` (rujukan/kontrol ulang). |
| **Prognosis & Keadaan Pulang** (`prognosa_id`, `keadaan_pulang_id`, `status_pulang_id`) | `ClinicalImpression`, `Condition`, `Encounter.hospitalization` | **SNOMED CT** (`ClinicalImpression.prognosisCodeableConcept`, `dischargeDisposition`), **HL7** | Kondisi klinis pulang (`stabil`, `perbaikan`, dll.) dapat dikirim sebagai `Condition` dengan SNOMED CT; cara keluar di `Encounter.hospitalization.dischargeDisposition`. |
| **Resep & Penyerahan Obat** (`sim_tr_resep`, `sim_tr_resep_detail`) | `Medication`, `MedicationRequest`, `MedicationDispense` | **KFA** (`http://sys-ids.kemkes.go.id/kfa`), **UCUM**, **SNOMED CT**, **HL7** | Obat wajib kode **KFA**, bentuk sediaan pakai `kode_kemkes` (`BS066`, dll.), aturan pakai pakai `HL7 v3-TimingEvent` (`AC`, `PC`, `C`), instruksi tambahan/metode pakai **SNOMED CT**. |
| **Resume Medis Akhir** (gabungan kunjungan) | `Composition` | **LOINC** `88645-7`, **Kemenkes** (`TK000003`–`TK000013`) | Mengikat seluruh resource di atas per section (`Anamnesis TK000003`, `Pemeriksaan Fisik TK000007`, `Diagnosis TK000004`, `Tindakan TK000005`, `Edukasi 34895-3`, `Perencanaan 18776-5`, `Farmasi TK000013`). |

## 2. Daftar Ringkas Penggunaan SNOMED CT di Rekam Medis

SNOMED CT (`system: "http://snomed.info/sct"`) dipakai khusus pada:
1. `Condition.code` — **Keluhan utama**, riwayat penyakit pribadi, dan keadaan klinis pulang (selain diagnosis ICD-10).
2. `AllergyIntolerance.code` & `.reaction.manifestation` — alergen non-obat & manifestasi reaksi alergi.
3. `Observation.valueCodeableConcept`, `.bodySite`, `.method`, `.interpretation` — temuan kualitatif (tingkat kesadaran, lokasi tubuh, metode).
4. `Procedure.code`, `.category`, `.bodySite`, `.outcome`, `.followUp` — termasuk **Edukasi** pasien.
5. `ClinicalImpression.prognosisCodeableConcept` — prognosis pasien.
6. `MedicationRequest.dosageInstruction.additionalInstruction` & `.method` — instruksi tambahan pemakaian obat.
7. `Encounter.reasonCode`, `.type`, `.hospitalization.dischargeDisposition` — alasan kunjungan & disposisi pulang.
