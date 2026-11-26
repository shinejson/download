/**
 * GuestVisitsService.js
 * Handles all CRUD operations for the Guest Visits module.
 *
 * Sheet: guest_visits
 * Columns: vid, visitor_name, visitor_contact, guest_room, guest_name,
 *          guest_response, visit_time, leave_time, purpose, notes,
 *          status, recorded_by, created_at
 *
 * Guest Status values: pending | approved | denied
 * Visit Status values:  scheduled | checked_in | checked_out | cancelled
 */

const VISITS_SHEET = 'guest_visits';
const VISITS_ID    = 'vid';

// Register sheet headers
(function () {
  if (typeof SHEET_HEADERS !== 'undefined') {
    SHEET_HEADERS[VISITS_SHEET] = [
      'vid', 'visitor_name', 'visitor_contact',
      'guest_room', 'guest_name', 'guest_response',
      'visit_time', 'leave_time', 'purpose', 'notes',
      'visit_status', 'recorded_by', 'created_at'
    ];
  }
})();

/** Ensure sheet headers. Called lazily on first access. */
function ensureVisitsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(VISITS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(VISITS_SHEET);
    const headers = [
      'vid', 'visitor_name', 'visitor_contact',
      'guest_room', 'guest_name', 'guest_response',
      'visit_time', 'leave_time', 'purpose', 'notes',
      'visit_status', 'recorded_by', 'created_at'
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1f2937')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 130);
    sheet.setColumnWidth(2, 160);
    sheet.setColumnWidth(3, 140);
  }
  return sheet;
}

/**
 * Returns all guest visit records (newest first).
 */
function getGuestVisits(opt_sid) {
  requirePermission_('guest_visits.view', opt_sid);
  ensureVisitsSheet_();
  const rows = readAll_(VISITS_SHEET);
  return rows.sort(function (a, b) {
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
}

/**
 * Creates a new guest visit record.
 * Required fields: visitor_name, visitor_contact, guest_room, guest_name, visit_time
 */
function createGuestVisit(data, opt_sid) {
  requirePermission_('guest_visits.create', opt_sid);
  ensureVisitsSheet_();

  if (!data) throw new Error('Visit data is required.');
  if (!String(data.visitor_name || '').trim()) throw new Error('Visitor name is required.');
  if (!String(data.visitor_contact || '').trim()) throw new Error('Visitor contact is required.');
  if (!String(data.guest_room || '').trim()) throw new Error('Guest room number is required.');
  if (!String(data.guest_name || '').trim()) throw new Error('Guest name is required.');
  if (!String(data.visit_time || '').trim()) throw new Error('Visit time is required.');

  const user = getCurrentUser_(opt_sid);
  const tz   = Session.getScriptTimeZone();
  const now  = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');

  const record = {
    vid:              genId_('VIS'),
    visitor_name:     String(data.visitor_name || '').trim(),
    visitor_contact:  String(data.visitor_contact || '').trim(),
    guest_room:       String(data.guest_room || '').trim(),
    guest_name:       String(data.guest_name || '').trim(),
    guest_response:   String(data.guest_response || 'pending').trim().toLowerCase(),
    visit_time:       String(data.visit_time || '').trim(),
    leave_time:       String(data.leave_time || '').trim(),
    purpose:          String(data.purpose || '').trim(),
    notes:            String(data.notes || '').trim(),
    visit_status:     String(data.visit_status || 'scheduled').trim().toLowerCase(),
    recorded_by:      user ? String(user.username || '') : '',
    created_at:       now
  };

  return createRow_(VISITS_SHEET, record);
}

/**
 * Updates an existing guest visit.
 */
function updateGuestVisit(id, data, opt_sid) {
  requirePermission_('guest_visits.edit', opt_sid);
  ensureVisitsSheet_();

  if (!id)   throw new Error('Visit ID is required.');
  if (!data) throw new Error('Visit data is required.');

  const updates = {};
  const fields = [
    'visitor_name', 'visitor_contact', 'guest_room', 'guest_name',
    'guest_response', 'visit_time', 'leave_time', 'purpose', 'notes', 'visit_status'
  ];
  fields.forEach(function (k) {
    if (data[k] !== undefined) updates[k] = String(data[k]).trim();
  });

  return updateRow_(VISITS_SHEET, VISITS_ID, id, updates);
}

/**
 * Deletes a guest visit record.
 */
function deleteGuestVisit(id, opt_sid) {
  requirePermission_('guest_visits.delete', opt_sid);
  ensureVisitsSheet_();
  if (!id) throw new Error('Visit ID is required.');
  return deleteRow_(VISITS_SHEET, VISITS_ID, id);
}

/**
 * Bulk delete multiple visit records.
 */
function deleteGuestVisitsBulk(ids, opt_sid) {
  requirePermission_('guest_visits.delete', opt_sid);
  if (!Array.isArray(ids) || ids.length === 0) return { success: true, count: 0 };
  let count = 0;
  ids.forEach(function (id) {
    try { deleteGuestVisit(id, opt_sid); count++; } catch (e) {}
  });
  return { success: true, count: count };
}

/**
 * Updates ONLY the guest_response field (Approved / Denied / Pending).
 */
function updateGuestResponse(id, response, opt_sid) {
  requirePermission_('guest_visits.edit', opt_sid);
  ensureVisitsSheet_();
  if (!id) throw new Error('Visit ID is required.');
  const clean = String(response || '').trim().toLowerCase();
  if (!['approved', 'denied', 'pending'].includes(clean)) {
    throw new Error('Invalid guest response. Use: approved, denied, or pending.');
  }
  return updateRow_(VISITS_SHEET, VISITS_ID, id, { guest_response: clean });
}

/**
 * Updates ONLY the visit_status field (scheduled / checked_in / checked_out / cancelled).
 */
function updateVisitStatus(id, status, opt_sid) {
  requirePermission_('guest_visits.edit', opt_sid);
  ensureVisitsSheet_();
  if (!id) throw new Error('Visit ID is required.');
  const clean = String(status || '').trim().toLowerCase();
  if (!['scheduled', 'checked_in', 'checked_out', 'cancelled'].includes(clean)) {
    throw new Error('Invalid visit status. Use: scheduled, checked_in, checked_out, or cancelled.');
  }
  const updates = { visit_status: clean };
  if (clean === 'checked_out' && !String(arguments[2] || '')) {
    // Auto-fill leave_time when checking out
    const tz  = Session.getScriptTimeZone();
    const now = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm');
    updates.leave_time = now;
  }
  return updateRow_(VISITS_SHEET, VISITS_ID, id, updates);
}

/**
 * Returns a quick summary for dashboard widgets.
 */
function getGuestVisitsSummary(opt_sid) {
  try {
    requirePermission_('guest_visits.view', opt_sid);
    ensureVisitsSheet_();
    const rows = readAll_(VISITS_SHEET);
    const total      = rows.length;
    const scheduled  = rows.filter(r => String(r.visit_status || '').toLowerCase() === 'scheduled').length;
    const checkedIn  = rows.filter(r => String(r.visit_status || '').toLowerCase() === 'checked_in').length;
    const checkedOut = rows.filter(r => String(r.visit_status || '').toLowerCase() === 'checked_out').length;
    const cancelled  = rows.filter(r => String(r.visit_status || '').toLowerCase() === 'cancelled').length;
    const approved   = rows.filter(r => String(r.guest_response || '').toLowerCase() === 'approved').length;
    const denied     = rows.filter(r => String(r.guest_response || '').toLowerCase() === 'denied').length;
    const pending    = rows.filter(r => String(r.guest_response || '').toLowerCase() === 'pending').length;
    return { total, scheduled, checkedIn, checkedOut, cancelled, approved, denied, pending };
  } catch (e) {
    return { total: 0, scheduled: 0, checkedIn: 0, checkedOut: 0, cancelled: 0, approved: 0, denied: 0, pending: 0 };
  }
}
