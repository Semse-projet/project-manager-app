/**
 * Nombres de evento PROPUESTOS para la confirmación por correo del dueño.
 * Todavía NO están en docs/foundation/EVENT_CATALOG.md como aprobados: están en la
 * sección "propuestos, no emitidos" y nadie los emite hasta que el responsable apruebe el spec.
 * `labor_hours.final_approved` sí existe en el catálogo y se reutiliza.
 */
export const OWNER_REVIEW_EVENTS = Object.freeze({
  requested: "owner_review.requested",
  attested: "owner_review.attested",
  returned: "owner_review.returned",
  remindersPaused: "owner_review.reminders_paused",
  finalApproved: "labor_hours.final_approved",
  planConfirmed: "crew_work_plan.confirmed",
  planChanged: "crew_work_plan.changed",
  planExpired: "crew_work_plan.expired",
  noticePublished: "owner_notice.published",
  noticeAcknowledged: "owner_notice.acknowledged",
  referralSent: "owner_referral.sent",
  referralAccepted: "owner_referral.accepted",
  referralDeclined: "owner_referral.declined",
  orgAuthorityGranted: "org_authority.granted",
  einSubmitted: "business_identity.ein_submitted",
  einChecked: "business_identity.ein_checked",
  // INC-C8-MAIL-001
  sendHeldIncomplete: "owner_review.send_held_incomplete",
  timesheetReopened: "owner_review.timesheet_reopened",
} as const);

export type OwnerReviewEventName = (typeof OWNER_REVIEW_EVENTS)[keyof typeof OWNER_REVIEW_EVENTS];

export const OWNER_REVIEW_EVENT_NAMES: readonly string[] = Object.freeze(Object.values(OWNER_REVIEW_EVENTS));
