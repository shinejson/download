/**
 * GuestVisitsService.js
 * Handles all CRUD operations for the Guest Visits module.
 *
 * Sheet: guest_visits
 * Columns: vid, visitor_name, visitor_contact, guest_room, guest_name,
 *          guest_response, visit_time, leave_time, purpose, notes,
 *          visit_status, recorded_by, created_at
 *
 * Guest Response values: pending | approved | denied
 * Visit Status values:   scheduled | checked_in | checked_out | cancelled
 */

const VISITS_SHEET = 'guest_visits';
const VISITS_ID    = 'vid';
const VISIT_DATETIME_KEYS = ['visittime', 'leavetime', 'createdat'];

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

/**
 * Returns the spreadsheet's timezone (or script timezone fallback).
 */
function getVisitsSheetTz_() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss && ss.getSpreadsheetTimeZone) {
      return ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone();
    }
  } catch (e) {}
  return Session.getScriptTimeZone();
}

/**
 * Normalizes a date/time input string into "yyyy-MM-dd HH:mm" (or "yyyy-MM-dd HH:mm:ss").
 */
function normalizeVisitDateTime_(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, getVisitsSheetTz_(), 'yyyy-MM-dd HH:mm');
  }
  const s = String(val).trim();
  if (!s) return '';
  // Convert HTML datetime-local "YYYY-MM-DDTHH:mm" -> "YYYY-MM-DD HH:mm"
  const m = s.match(/^(\d{4}-\d{1,2}-\d{1,2})[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (m) {
    const dp = m[1].split('-');
    const yyyy = dp[0];
    const mm = dp[1].padStart(2, '0');
    const dd = dp[2].padStart(2, '0');
    const hh = m[2].padStart(2, '0');
    const mi = m[3].padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}${m[4] !== undefined ? ':' + m[4].padStart(2, '0') : ''}`;
  }
  return s;
}

/**
 * Converts a guest_visits sheet row into an object while preserving HH:mm on Date cells.
 */
function visitRowToObj_(headers, row, ssTz) {
  const tz = ssTz || getVisitsSheetTz_();
  const obj = {};
  headers.forEach(function (h, i) {
    let v = row[i];
    const nk = normKey_(h);
    if (v instanceof Date && !isNaN(v.getTime())) {
      if (nk === 'createdat') {
        v = Utilities.formatDate(v, tz, 'yyyy-MM-dd HH:mm:ss');
      } else if (VISIT_DATETIME_KEYS.includes(nk)) {
        v = Utilities.formatDate(v, tz, 'yyyy-MM-dd HH:mm');
      } else {
        v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      }
    } else if (v !== null && v !== undefined) {
      v = String(v);
    } else {
      v = '';
    }
    obj[h] = v;
    if (nk && obj[nk] === undefined) {
      obj[nk] = v;
    }
  });
  return obj;
}

/**
 * Reads all guest_visits rows preserving date+time values.
 */
function readVisitsAll_() {
  const sheet = ensureVisitsSheet_();
  const headers = getHeaders_(sheet, VISITS_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || headers.length === 0) return [];
  const ssTz = getVisitsSheetTz_();
  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  return values.map(function (row) {
    return visitRowToObj_(headers, row, ssTz);
  });
}

/**
 * Writes a new row into guest_visits with plain-text formatting on datetime columns
 * so Google Sheets does not strip or timezone-shift the saved time.
 */
function createVisitRow_(data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = ensureVisitsSheet_();
    const headers = getHeaders_(sheet, VISITS_SHEET);
    const ssTz = getVisitsSheetTz_();
    const rowNum = Math.max(sheet.getLastRow(), 1) + 1;

    const row = headers.map(function (h) {
      const nk = normKey_(h);
      let val = data[h] !== undefined ? data[h] : (nk && data[nk] !== undefined ? data[nk] : '');
      if (val instanceof Date && !isNaN(val.getTime())) {
        val = Utilities.formatDate(val, ssTz, nk === 'createdat' ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd HH:mm');
      }
      return val !== null && val !== undefined ? val : '';
    });

    headers.forEach(function (h, i) {
      if (VISIT_DATETIME_KEYS.includes(normKey_(h))) {
        sheet.getRange(rowNum, i + 1).setNumberFormat('@');
      }
    });

    sheet.getRange(rowNum, 1, 1, headers.length).setValues([row]);
    return visitRowToObj_(headers, row, ssTz);
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/**
 * Updates an existing row in guest_visits preserving datetime values as plain text.
 */
function updateVisitRow_(idValue, data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rowNum = findRowById_(VISITS_SHEET, VISITS_ID, idValue);
    if (rowNum === -1) throw new Error('Record not found: ' + idValue);

    const sheet = ensureVisitsSheet_();
    const headers = getHeaders_(sheet, VISITS_SHEET);
    const ssTz = getVisitsSheetTz_();
    const current = sheet.getRange(rowNum, 1, 1, headers.length).getValues()[0];

    const updated = headers.map(function (h, i) {
      const nk = normKey_(h);
      if (data[h] !== undefined) return data[h];
      if (nk && data[nk] !== undefined) return data[nk];
      const existing = current[i];
      if (existing instanceof Date && !isNaN(existing.getTime())) {
        if (nk === 'createdat') {
          return Utilities.formatDate(existing, ssTz, 'yyyy-MM-dd HH:mm:ss');
        }
        if (VISIT_DATETIME_KEYS.includes(nk)) {
          return Utilities.formatDate(existing, ssTz, 'yyyy-MM-dd HH:mm');
        }
        return Utilities.formatDate(existing, ssTz, 'yyyy-MM-dd');
      }
      return existing !== null && existing !== undefined ? existing : '';
    });

    headers.forEach(function (h, i) {
      if (VISIT_DATETIME_KEYS.includes(normKey_(h))) {
        sheet.getRange(rowNum, i + 1).setNumberFormat('@');
      }
    });

    sheet.getRange(rowNum, 1, 1, headers.length).setValues([updated]);
    return visitRowToObj_(headers, updated, ssTz);
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/** Ensure sheet exists and headers are initialized. */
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
    // Format datetime columns as plain text
    [7, 8, 13].forEach(function (col) {
      sheet.getRange(2, col, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    });
  }
  return sheet;
}

/**
 * Returns all guest visit records (newest first).
 */
function getGuestVisits(opt_sid) {
  requirePermission_('guest_visits.view', opt_sid);
  const rows = readVisitsAll_();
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

  const visitTime = normalizeVisitDateTime_(data.visit_time);
  const leaveTime = normalizeVisitDateTime_(data.leave_time);
  if (!visitTime) throw new Error('Visit time is required.');
  if (leaveTime && leaveTime < visitTime) {
    throw new Error('Leave time cannot be earlier than visit time.');
  }

  let guestResponse = String(data.guest_response || 'pending').trim().toLowerCase();
  if (!['pending', 'approved', 'denied'].includes(guestResponse)) {
    guestResponse = 'pending';
  }

  let visitStatus = String(data.visit_status || 'scheduled').trim().toLowerCase().replace(/\s+/g, '_');
  if (!['scheduled', 'checked_in', 'checked_out', 'cancelled'].includes(visitStatus)) {
    visitStatus = 'scheduled';
  }

  const user = getCurrentUser_(opt_sid);
  const clientCreated = normalizeVisitDateTime_(data.client_created_at);
  const now = clientCreated || Utilities.formatDate(new Date(), getVisitsSheetTz_(), 'yyyy-MM-dd HH:mm:ss');

  const record = {
    vid:              genId_('VIS'),
    visitor_name:     String(data.visitor_name || '').trim(),
    visitor_contact:  String(data.visitor_contact || '').trim(),
    guest_room:       String(data.guest_room || '').trim(),
    guest_name:       String(data.guest_name || '').trim(),
    guest_response:   guestResponse,
    visit_time:       visitTime,
    leave_time:       leaveTime,
    purpose:          String(data.purpose || '').trim(),
    notes:            String(data.notes || '').trim(),
    visit_status:     visitStatus,
    recorded_by:      user ? String(user.username || '') : '',
    created_at:       now
  };

  return createVisitRow_(record);
}

/**
 * Updates an existing guest visit.
 */
function updateGuestVisit(id, data, opt_sid) {
  requirePermission_('guest_visits.edit', opt_sid);
  ensureVisitsSheet_();

  if (!id)   throw new Error('Visit ID is required.');
  if (!data) throw new Error('Visit data is required.');

  const existing = readVisitsAll_().find(function (r) {
    return String(r[VISITS_ID] || r.vid || '').trim() === String(id).trim();
  });
  if (!existing) throw new Error('Visit record not found: ' + id);

  const updates = {};
  const textFields = ['visitor_name', 'visitor_contact', 'guest_room', 'guest_name', 'purpose', 'notes'];
  textFields.forEach(function (k) {
    if (data[k] !== undefined) updates[k] = String(data[k]).trim();
  });

  if (data.guest_response !== undefined) {
    const resp = String(data.guest_response || '').trim().toLowerCase();
    if (!['pending', 'approved', 'denied'].includes(resp)) {
      throw new Error('Invalid guest response. Use: pending, approved, or denied.');
    }
    updates.guest_response = resp;
  }

  if (data.visit_status !== undefined) {
    const st = String(data.visit_status || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (!['scheduled', 'checked_in', 'checked_out', 'cancelled'].includes(st)) {
      throw new Error('Invalid visit status. Use: scheduled, checked_in, checked_out, or cancelled.');
    }
    updates.visit_status = st;
  }

  if (data.visit_time !== undefined) {
    updates.visit_time = normalizeVisitDateTime_(data.visit_time);
  }
  if (data.leave_time !== undefined) {
    updates.leave_time = normalizeVisitDateTime_(data.leave_time);
  }

  const finalVisitor = updates.visitor_name !== undefined ? updates.visitor_name : String(existing.visitor_name || '').trim();
  const finalContact = updates.visitor_contact !== undefined ? updates.visitor_contact : String(existing.visitor_contact || '').trim();
  const finalRoom    = updates.guest_room !== undefined ? updates.guest_room : String(existing.guest_room || '').trim();
  const finalGuest   = updates.guest_name !== undefined ? updates.guest_name : String(existing.guest_name || '').trim();
  const finalVisit   = updates.visit_time !== undefined ? updates.visit_time : normalizeVisitDateTime_(existing.visit_time);
  const finalLeave   = updates.leave_time !== undefined ? updates.leave_time : normalizeVisitDateTime_(existing.leave_time);

  if (!finalVisitor) throw new Error('Visitor name is required.');
  if (!finalContact) throw new Error('Visitor contact is required.');
  if (!finalRoom)    throw new Error('Guest room number is required.');
  if (!finalGuest)   throw new Error('Guest name is required.');
  if (!finalVisit)   throw new Error('Visit time is required.');
  if (finalLeave && finalLeave < finalVisit) {
    throw new Error('Leave time cannot be earlier than visit time.');
  }

  return updateVisitRow_(id, updates);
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
  return updateVisitRow_(id, { guest_response: clean });
}

/**
 * Updates ONLY the visit_status field (scheduled / checked_in / checked_out / cancelled).
 * Supports (id, status, opt_leaveTime, opt_sid) or legacy (id, status, opt_sid).
 */
function updateVisitStatus(id, status, opt_leaveTimeOrSid, opt_sid) {
  let leaveTimeArg = '';
  let sid = opt_sid;
  if (opt_leaveTimeOrSid && /^\d{4}-\d{2}-\d{2}/.test(String(opt_leaveTimeOrSid).trim())) {
    leaveTimeArg = normalizeVisitDateTime_(opt_leaveTimeOrSid);
  } else if (sid === undefined) {
    sid = opt_leaveTimeOrSid;
  }

  requirePermission_('guest_visits.edit', sid);
  ensureVisitsSheet_();
  if (!id) throw new Error('Visit ID is required.');
  const clean = String(status || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!['scheduled', 'checked_in', 'checked_out', 'cancelled'].includes(clean)) {
    throw new Error('Invalid visit status. Use: scheduled, checked_in, checked_out, or cancelled.');
  }
  const updates = { visit_status: clean };
  if (clean === 'checked_out') {
    updates.leave_time = leaveTimeArg || Utilities.formatDate(new Date(), getVisitsSheetTz_(), 'yyyy-MM-dd HH:mm');
  }
  return updateVisitRow_(id, updates);
}

/**
 * Returns a quick summary for dashboard widgets.
 */
function getGuestVisitsSummary(opt_sid) {
  try {
    requirePermission_('guest_visits.view', opt_sid);
    const rows = readVisitsAll_();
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
