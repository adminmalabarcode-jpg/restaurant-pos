import type { ClinicSettings, Settings } from "./types";

/** Specialties a clinic can run. Each one adds its own tools to the consultation screen. */
export type ClinicCategory =
  | "general" | "dental" | "eye" | "ent" | "peds" | "gyn" | "derm" | "ortho" | "physio" | "ayur";

export const CLINIC_CATEGORIES: { key: ClinicCategory; code: string; label: string; hint: string; tools: string[] }[] = [
  { key: "general", code: "GP", label: "General medicine", hint: "OPD, vitals, follow-ups", tools: ["Vitals chart", "Chronic care follow-up"] },
  { key: "dental", code: "DN", label: "Dental", hint: "Tooth chart, treatment plans", tools: ["Interactive tooth chart", "Treatment plan & stages", "X-ray / photo gallery", "Lab work orders (crown, denture)"] },
  { key: "eye", code: "EY", label: "Eye / Ophthalmology", hint: "Vision, refraction, glasses Rx", tools: ["Visual acuity & refraction", "Spectacle prescription"] },
  { key: "ent", code: "EN", label: "ENT", hint: "Ear, nose, throat findings", tools: ["Audiogram notes", "ENT exam diagram"] },
  { key: "peds", code: "PD", label: "Pediatrics", hint: "Growth, vaccines", tools: ["Growth chart", "Vaccination schedule"] },
  { key: "gyn", code: "GY", label: "Gynecology / OBG", hint: "Pregnancy, scans", tools: ["Pregnancy tracker (LMP/EDD)", "Scan records"] },
  { key: "derm", code: "DR", label: "Dermatology & skin", hint: "Before/after photos, sessions", tools: ["Before/after photos", "Procedure sessions"] },
  { key: "ortho", code: "OR", label: "Orthopedics", hint: "X-rays, plaster, procedures", tools: ["Body-part marking", "Procedure notes"] },
  { key: "physio", code: "PT", label: "Physiotherapy", hint: "Session packages", tools: ["Session packages", "Exercise plans"] },
  { key: "ayur", code: "AY", label: "Ayurveda / Homeo", hint: "Therapy, medicine stock", tools: ["Therapy schedule", "Medicine preparation stock"] },
];

/** Clinic add-ons the software provider switches on per clinic. */
export const CLINIC_ADDONS: { key: string; label: string; hint: string }[] = [
  { key: "booking", label: "Online booking page & QR", hint: "Patients pick doctor and slot from a link" },
  { key: "whatsapp", label: "WhatsApp reminders & Rx", hint: "Visit reminders, recall, Rx and bill on WhatsApp" },
  { key: "consent", label: "Digital consent forms", hint: "Patient signs on a tablet before a procedure" },
  { key: "pharmacy", label: "In-house pharmacy & stock", hint: "Dispense from Rx, batch & expiry tracking" },
  { key: "lab", label: "Lab orders", hint: "Crowns, dentures, tests — sent, due, received" },
  { key: "tpa", label: "Insurance / TPA billing", hint: "Claim amount, approval no., patient share" },
  { key: "branches", label: "Multi-branch", hint: "One owner, many clinics, shared patients" },
  { key: "docapp", label: "Doctor mobile view", hint: "Queue, consult and earnings on phone" },
  { key: "offline", label: "Offline mode", hint: "Keeps billing running when internet drops" },
];

export const DEFAULT_CLINIC: ClinicSettings = {
  categories: ["general"],
  addons: { booking: true, whatsapp: true, consent: true, pharmacy: false, lab: false, tpa: false, branches: false, docapp: true, offline: false },
};

export function clinicOf(s: Pick<Settings, "clinic"> | null | undefined): ClinicSettings {
  const c = s?.clinic;
  return {
    categories: c?.categories?.length ? c.categories : DEFAULT_CLINIC.categories,
    addons: { ...DEFAULT_CLINIC.addons, ...(c?.addons ?? {}) },
  };
}

export function categoryLabel(key: string) {
  return CLINIC_CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

/** "Dental clinic" or "Multi-specialty · 3 departments". */
export function clinicSummary(categories: string[]) {
  if (categories.length === 0) return "Pick at least one category";
  if (categories.length === 1) return `${categoryLabel(categories[0])} clinic`;
  return `Multi-specialty · ${categories.length} departments`;
}

// ---------- Rights matrix (who can do what), defaults by category ----------

export const CLINIC_ROLES = ["Owner", "Doctor", "Front desk", "Nurse", "Pharmacy", "Lab", "Accounts"] as const;
export type Access = "f" | "v" | "o" | "n";
export const ACCESS: Record<Access, { mark: string; label: string; cls: string }> = {
  f: { mark: "F", label: "Full", cls: "bg-[#0B6E6E] text-white ring-[#0B6E6E]" },
  v: { mark: "V", label: "View only", cls: "bg-[#CFE7E6] text-[#084F4F] ring-[#CFE7E6]" },
  o: { mark: "O", label: "Own patients only", cls: "bg-[#FBE6CF] text-[#8A4307] ring-[#FBE6CF]" },
  n: { mark: "–", label: "No access", cls: "bg-white text-muted ring-line" },
};
export const NEXT_ACCESS: Record<Access, Access> = { f: "v", v: "o", o: "n", n: "f" };

export type RightRow = { group?: string; label: string; access: string; category?: ClinicCategory };

/** Rows shown for these categories. Category rows only appear when that category is on. */
export function defaultRights(categories: string[]): RightRow[] {
  const rows: RightRow[] = [
    { group: "Front desk", label: "Book & reschedule appointments", access: "ffffnnn" },
    { label: "Register & edit patient details", access: "ffffnnv" },
    { label: "Call next token / manage queue", access: "fffvnnn" },
    { group: "Clinical", label: "View medical history & notes", access: "foovnvn" },
    { label: "Write diagnosis & prescription", access: "nonnnnn" },
    { label: "Tooth chart & treatment plan", access: "vovvnnn", category: "dental" },
    { label: "Refraction & glasses Rx", access: "vovvnnn", category: "eye" },
    { label: "Growth chart & vaccination record", access: "vofvnnn", category: "peds" },
    { label: "Pregnancy tracker & scans", access: "vovvnnn", category: "gyn" },
    { label: "Upload X-rays & photos", access: "fofffnn" },
    { label: "Lab work orders", access: "fovnnfn" },
    { group: "Billing & stock", label: "Create bills & take payment", access: "fvfnfnf" },
    { label: "Discounts & refunds", access: "fnnnnnv" },
    { label: "Dispense medicines & stock", access: "fnnnfnv" },
    { group: "Admin", label: "Reports: revenue & doctor share", access: "fonnnnf" },
    { label: "Manage staff & user rights", access: "fnnnnnn" },
  ];
  return rows.filter((r) => !r.category || categories.includes(r.category));
}

// ---------- Sample data for the screens (replaced by real tables in the next step) ----------

export type Doctor = { id: string; initials: string; name: string; specialty: string; room: string; prefix: string; tone: string; ink: string; status: "consult" | "break" | "off"; fee: string; share: string; days: string };

export const SAMPLE_DOCTORS: Doctor[] = [
  { id: "d1", initials: "RN", name: "Dr. Rahul Nair", specialty: "Orthodontist", room: "Room 1", prefix: "D", tone: "#CFE7E6", ink: "#084F4F", status: "consult", fee: "500", share: "40% of procedures", days: "Mon–Sat" },
  { id: "d2", initials: "SK", name: "Dr. Sana Kareem", specialty: "Endodontist", room: "Room 2", prefix: "E", tone: "#FBE6CF", ink: "#8A4307", status: "consult", fee: "500", share: "50% after lab cost", days: "Mon, Wed, Fri" },
  { id: "d3", initials: "AM", name: "Dr. Arun Menon", specialty: "General dentist", room: "Room 3", prefix: "G", tone: "#E4E6F7", ink: "#33388A", status: "break", fee: "300", share: "Salaried", days: "Mon–Sat" },
];

export type QueueStatus = "in" | "waiting" | "checked" | "booked" | "late" | "done";
export const QUEUE_STATUS: Record<QueueStatus, { label: string; cls: string }> = {
  in: { label: "In room", cls: "bg-[#0E1B22] text-white" },
  waiting: { label: "Waiting", cls: "bg-[#FBE6CF] text-[#8A4307]" },
  checked: { label: "Checked in", cls: "bg-[#CFE7E6] text-[#084F4F]" },
  booked: { label: "Booked", cls: "bg-sand text-muted" },
  late: { label: "Late", cls: "bg-rose-100 text-rose-800" },
  done: { label: "Done", cls: "bg-emerald-100 text-emerald-800" },
};

export type Token = { token: string; doctorId: string; patientId: string; patient: string; reason: string; time: string; status: QueueStatus; source: "walkin" | "online" | "phone" };

export const SAMPLE_QUEUE: Token[] = [
  { token: "D-07", doctorId: "d1", patientId: "p2", patient: "Fathima Rasheed", reason: "Braces review", time: "11:00", status: "in", source: "phone" },
  { token: "D-08", doctorId: "d1", patientId: "p1", patient: "Anjana Krishnan", reason: "Follow-up", time: "11:30", status: "checked", source: "online" },
  { token: "D-09", doctorId: "d1", patientId: "p3", patient: "Mohammed Ashiq", reason: "Tooth pain", time: "Walk-in", status: "waiting", source: "walkin" },
  { token: "D-10", doctorId: "d1", patientId: "p4", patient: "Lakshmi Varma", reason: "Scaling", time: "12:00", status: "booked", source: "online" },
  { token: "E-04", doctorId: "d2", patientId: "p5", patient: "Joseph Mathew", reason: "RCT sitting 2", time: "10:45", status: "in", source: "phone" },
  { token: "E-05", doctorId: "d2", patientId: "p6", patient: "Riya Thomas", reason: "RCT", time: "11:15", status: "late", source: "online" },
  { token: "E-06", doctorId: "d2", patientId: "p7", patient: "Abdul Salam", reason: "Swelling", time: "Walk-in", status: "waiting", source: "walkin" },
  { token: "E-07", doctorId: "d2", patientId: "p8", patient: "Neha Pillai", reason: "Crown fit", time: "12:30", status: "booked", source: "phone" },
  { token: "G-12", doctorId: "d3", patientId: "p9", patient: "Arjun Das", reason: "Check-up", time: "Walk-in", status: "waiting", source: "walkin" },
  { token: "G-13", doctorId: "d3", patientId: "p10", patient: "Sreya Nambiar", reason: "Filling", time: "12:00", status: "checked", source: "online" },
];

export type Patient = { id: string; code: string; name: string; sex: "F" | "M"; age: number; phone: string; since: string; allergy?: string; alert?: string; lastVisit: string; balance: number; visits: number };

export const SAMPLE_PATIENTS: Patient[] = [
  { id: "p1", code: "SDC-0412", name: "Anjana Krishnan", sex: "F", age: 24, phone: "98470 12345", since: "Mar 2025", allergy: "Penicillin", alert: "Asthma", lastVisit: "08 Dec", balance: 9000, visits: 6 },
  { id: "p2", code: "SDC-0388", name: "Fathima Rasheed", sex: "F", age: 19, phone: "94460 22110", since: "Jan 2025", lastVisit: "Today", balance: 0, visits: 11 },
  { id: "p3", code: "SDC-0501", name: "Mohammed Ashiq", sex: "M", age: 33, phone: "97450 66789", since: "Today", lastVisit: "Today", balance: 0, visits: 1 },
  { id: "p4", code: "SDC-0219", name: "Lakshmi Varma", sex: "F", age: 52, phone: "98950 44120", since: "Jun 2024", alert: "Diabetes", lastVisit: "02 Sep", balance: 0, visits: 4 },
  { id: "p5", code: "SDC-0455", name: "Joseph Mathew", sex: "M", age: 41, phone: "94953 30021", since: "Oct 2025", lastVisit: "Today", balance: 6500, visits: 3 },
  { id: "p6", code: "SDC-0470", name: "Riya Thomas", sex: "F", age: 28, phone: "90370 11223", since: "Nov 2025", allergy: "Latex", lastVisit: "01 Dec", balance: 4000, visits: 2 },
];

export type LabOrder = { id: string; patient: string; tooth?: string; work: string; lab: string; sent: string; due: string; status: "sent" | "due" | "received" | "fitted"; cost: number };
export const SAMPLE_LAB: LabOrder[] = [
  { id: "L-118", patient: "Joseph Mathew", tooth: "36", work: "Zirconia crown", lab: "Precision Dental Lab", sent: "02 Dec", due: "09 Dec", status: "due", cost: 3500 },
  { id: "L-117", patient: "Lakshmi Varma", work: "Upper complete denture", lab: "Smile Craft Lab", sent: "28 Nov", due: "10 Dec", status: "sent", cost: 6000 },
  { id: "L-115", patient: "Fathima Rasheed", work: "Retainer", lab: "Precision Dental Lab", sent: "20 Nov", due: "27 Nov", status: "received", cost: 1800 },
  { id: "L-112", patient: "Riya Thomas", tooth: "11", work: "PFM crown", lab: "Smile Craft Lab", sent: "14 Nov", due: "21 Nov", status: "fitted", cost: 2200 },
];

export type Medicine = { id: string; name: string; form: string; batch: string; expiry: string; stock: number; low: number; price: number; gst: number };
export const SAMPLE_MEDICINES: Medicine[] = [
  { id: "m1", name: "Amoxicillin 500 mg", form: "Capsule", batch: "AMX2411", expiry: "08/26", stock: 240, low: 50, price: 6, gst: 12 },
  { id: "m2", name: "Ibuprofen 400 mg", form: "Tablet", batch: "IBU2409", expiry: "03/26", stock: 36, low: 50, price: 3, gst: 12 },
  { id: "m3", name: "Chlorhexidine mouthwash 150 ml", form: "Liquid", batch: "CHX2502", expiry: "02/27", stock: 18, low: 10, price: 95, gst: 18 },
  { id: "m4", name: "Metronidazole 400 mg", form: "Tablet", batch: "MTZ2407", expiry: "01/26", stock: 120, low: 40, price: 2, gst: 12 },
  { id: "m5", name: "Paracetamol 650 mg", form: "Tablet", batch: "PCM2501", expiry: "12/26", stock: 400, low: 100, price: 2, gst: 12 },
];

export type Rx = { drug: string; dose: string; days: string; when: string };
export const SAMPLE_RX: Rx[] = [
  { drug: "Amoxicillin 500 mg", dose: "1-0-1", days: "5 days", when: "After food" },
  { drug: "Ibuprofen 400 mg", dose: "1-0-1", days: "3 days", when: "If pain" },
  { drug: "Chlorhexidine mouthwash", dose: "10 ml rinse", days: "7 days", when: "Twice daily" },
];

/** Upper and lower teeth in FDI numbering, patient's right to left. */
export const UPPER_TEETH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER_TEETH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export type ToothMark = "caries" | "filled" | "rct" | "crown" | "missing";
export const TOOTH_MARKS: Record<ToothMark | "healthy", { label: string; code: string; cls: string; procedure: string }> = {
  healthy: { label: "Healthy", code: "", cls: "bg-white ring-line text-ink", procedure: "" },
  caries: { label: "Caries", code: "C", cls: "bg-[#FBE6CF] ring-[#C26A12] text-[#8A4307]", procedure: "Composite filling" },
  filled: { label: "Filled", code: "F", cls: "bg-[#D6E4FA] ring-[#3B6FC4] text-[#1E3F7A]", procedure: "Review old filling" },
  rct: { label: "RCT", code: "RCT", cls: "bg-rose-100 ring-rose-700 text-rose-800", procedure: "Root canal treatment" },
  crown: { label: "Crown", code: "CR", cls: "bg-[#F3E8B5] ring-[#A07D0B] text-[#5E4806]", procedure: "Crown (PFM / zirconia)" },
  missing: { label: "Missing", code: "×", cls: "bg-sand ring-muted/40 text-muted", procedure: "Implant / bridge — discuss" },
};

export function rupees(n: number) {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}
