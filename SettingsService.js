const SETTINGS_SHEET = 'settings';

/**
 * Returns public brand identity and operational defaults accessible to all users (admin, staff, manager, viewer)
 * and unauthenticated login screen. Does NOT contain sensitive credentials (passwords, SMTP details).
 */
function getPublicBrandSettings() {
  try {
    const sheet = getSheet_(SETTINGS_SHEET);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return getDefaultBrand_();
    const data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    const map = {};
    data.forEach(r => {
      const k = String(r[0] != null ? r[0] : '').trim().toLowerCase();
      if (k) map[k] = r[1] != null ? String(r[1]).trim() : '';
    });

    const companyName = map['company_name'] || map['app_display_name'] || 'Conference Records';
    return {
      company_name: companyName,
      company_tagline: map['company_tagline'] || '',
      company_logo: map['company_logo'] || '',
      company_phone: map['company_phone'] || '',
      company_email: map['company_email'] || '',
      company_currency: map['company_currency'] || '$',
      company_address: map['company_address'] || '',
      company_footer_note: map['company_footer_note'] || '',
      session_timeout_mins: map['session_timeout_mins'] || '30',
      default_page_size: map['default_page_size'] || '10',
      date_format: map['date_format'] || 'YYYY-MM-DD'
    };
  } catch (err) {
    console.error('getPublicBrandSettings error:', err);
    return getDefaultBrand_();
  }
}

function getDefaultBrand_() {
  return {
    company_name: 'Conference Records',
    company_tagline: '',
    company_logo: '',
    company_phone: '',
    company_email: '',
    company_currency: '$',
    company_address: '',
    company_footer_note: '',
    session_timeout_mins: '30',
    default_page_size: '10',
    date_format: 'YYYY-MM-DD'
  };
}

function getSettings() {
  requirePermission_('settings.view');
  const sheet = getSheet_(SETTINGS_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const numCols = Math.max(2, sheet.getLastColumn());
  const data = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  return data.map(r => ({
    key: String(r[0] != null ? r[0] : '').trim(),
    value: r[1] != null ? String(r[1]) : ''
  })).filter(r => r.key);
}

function getSettingsMap() {
  // If user does not have settings.view (manager, staff, viewer),
  // gracefully return the public brand settings instead of throwing an error!
  try {
    requirePermission_('settings.view');
  } catch (e) {
    return getPublicBrandSettings();
  }
  const rows = getSettings();
  const map = {};
  rows.forEach(r => {
    const k = r.key;
    if (k) {
      map[k] = r.value != null ? String(r.value) : '';
      map[k.toLowerCase()] = map[k];
      map[k.toLowerCase().replace(/[^a-z0-9]/g, '_')] = map[k];
    }
  });
  return map;
}

function saveSetting(key, value) {
  requirePermission_('settings.edit');
  if (!key) throw new Error('Setting key cannot be empty.');
  const sheet = getSheet_(SETTINGS_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    sheet.appendRow([String(key).trim(), value != null ? String(value) : '']);
    return { key: key, value: value };
  }
  const data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  const idx = data.findIndex(r => String(r[0]).trim() === String(key).trim());
  if (idx === -1) {
    sheet.appendRow([String(key).trim(), value != null ? String(value) : '']);
  } else {
    sheet.getRange(idx + 2, 2).setValue(value != null ? String(value) : '');
  }
  return { key: key, value: value };
}

function saveSettingsBatch(settingsMap) {
  requirePermission_('settings.edit');
  if (!settingsMap || typeof settingsMap !== 'object') {
    throw new Error('Invalid settings payload.');
  }

  const sheet = getSheet_(SETTINGS_SHEET);
  const lastRow = sheet.getLastRow();
  const existingKeys = new Map();

  if (lastRow >= 2) {
    const data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    data.forEach((r, i) => {
      const k = String(r[0] || '').trim();
      if (k) existingKeys.set(k, i + 2); // row index in sheet (1-based)
    });
  }

  const newRows = [];
  Object.keys(settingsMap).forEach(key => {
    const cleanKey = String(key).trim();
    if (!cleanKey) return;
    const val = settingsMap[key] != null ? String(settingsMap[key]) : '';

    if (existingKeys.has(cleanKey)) {
      const rowNum = existingKeys.get(cleanKey);
      sheet.getRange(rowNum, 2).setValue(val);
    } else {
      newRows.push([cleanKey, val]);
    }
  });

  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, 2).setValues(newRows);
  }

  return { success: true, count: Object.keys(settingsMap).length };
}

function deleteSetting(key) {
  requirePermission_('settings.edit');
  if (!key) throw new Error('Key cannot be empty.');
  const sheet = getSheet_(SETTINGS_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { success: true };
  const data = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  const idx = data.findIndex(r => String(r[0]).trim() === String(key).trim());
  if (idx !== -1) {
    sheet.deleteRow(idx + 2);
  }
  return { success: true, key: key };
}

function sendTestEmail(targetEmail) {
  requirePermission_('settings.edit');
  const recipient = String(targetEmail || '').trim();
  if (!recipient || !recipient.includes('@') || !recipient.includes('.')) {
    throw new Error('Please enter a valid recipient email address.');
  }

  const settings = getSettingsMap();
  const companyName = settings['company_name'] || 'Conference Records System';
  const senderName = settings['email_sender_name'] || companyName;

  const subject = `[Test Email] Configuration verified for ${companyName}`;
  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 10px; background: #ffffff;">
      <div style="border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 18px;">
        <h2 style="color: #1e3a8a; margin: 0; font-size: 20px;">Email System Test Successful</h2>
        <span style="color: #64748b; font-size: 13px;">Sent from ${senderName}</span>
      </div>
      <p style="color: #334155; font-size: 14px; line-height: 1.6;">
        Hello,
      </p>
      <p style="color: #334155; font-size: 14px; line-height: 1.6;">
        This is a verification test confirming that your email notification configuration in <strong>${companyName}</strong> is operational and ready to send event alerts.
      </p>
      <div style="background: #f8fafc; border-left: 4px solid #2563eb; padding: 12px 16px; margin: 20px 0; border-radius: 0 6px 6px 0;">
        <p style="margin: 0; font-size: 13px; color: #475569;"><strong>Timestamp:</strong> ${new Date().toLocaleString()}</p>
        <p style="margin: 4px 0 0 0; font-size: 13px; color: #475569;"><strong>Status:</strong> Active &amp; Ready</p>
      </div>
      <p style="color: #64748b; font-size: 12px; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 12px;">
        ${settings['email_signature'] || 'Conference Management System &bull; Powered by Google Apps Script'}
      </p>
    </div>
  `;

  MailApp.sendEmail({
    to: recipient,
    subject: subject,
    name: senderName,
    htmlBody: htmlBody
  });

  return { success: true, recipient: recipient };
}

function sendConferenceAlert_(action, conferenceRecord) {
  try {
    const settings = getSettingsMap();
    if (settings['email_notifications_enabled'] !== 'true') return;

    // Drafts are working copies: never send notification emails for drafts.
    if (conferenceRecord && String(conferenceRecord.status || '').trim().toLowerCase() === 'draft') return;

    if (action === 'create' && settings['email_notify_on_create'] !== 'true') return;
    if (action === 'edit' && settings['email_notify_on_edit'] !== 'true') return;
    if (action === 'approve' && settings['email_notify_on_edit'] !== 'true' && settings['email_notify_on_create'] !== 'true') return;
    if (action === 'delete' && settings['email_notify_on_delete'] !== 'true') return;

    const recipients = String(settings['email_recipients'] || '')
      .split(',')
      .map(e => e.trim())
      .filter(e => e.includes('@'));

    if (recipients.length === 0) return;

    const companyName = settings['company_name'] || 'Conference Records';
    const senderName = settings['email_sender_name'] || companyName;
    const prefix = settings['email_subject_prefix'] || `[${companyName}]`;

    const confName = conferenceRecord ? (conferenceRecord['conference name'] || 'Event') : 'Event';
    const confDate = conferenceRecord && conferenceRecord.date ? String(conferenceRecord.date) : 'N/A';
    const confPax = conferenceRecord && conferenceRecord.pax ? String(conferenceRecord.pax) : 'N/A';
    const confMid = conferenceRecord && conferenceRecord.mid ? String(conferenceRecord.mid) : '';
    const confStatus = conferenceRecord && conferenceRecord.status ? String(conferenceRecord.status) : (action === 'approve' ? 'Approved' : 'Pending');

    const actionLabels = {
      create: 'New Conference Scheduled',
      edit: 'Conference Menu Updated',
      approve: 'Conference Menu Approved',
      delete: 'Conference Event Deleted'
    };
    const title = actionLabels[action] || 'Conference Event Alert';
    const subject = `${prefix} ${title}: ${confName}`;

    // Attach PDF Production Sheet for menu events (create, edit, approve)
    let attachments = [];
    let hasPdfAttachment = false;
    if (action !== 'delete' && conferenceRecord && conferenceRecord.menu && typeof generateProductionSheetPdf_ === 'function') {
      try {
        const pdfBlob = generateProductionSheetPdf_(conferenceRecord);
        if (pdfBlob) {
          attachments.push(pdfBlob);
          hasPdfAttachment = true;
        }
      } catch (pdfErr) {
        console.error('Non-critical: Failed to attach production sheet PDF to alert email:', pdfErr);
      }
    }

    const htmlBody = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h3 style="color: #1e40af; margin-top: 0;">${title}</h3>
        <p style="color: #374151; font-size: 14px;">An event has been <strong>${action.toUpperCase()}D</strong> in the Catering Production System.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13.5px;">
          <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 8px 0; font-weight: bold; color: #4b5563; width: 140px;">Event Name:</td>
            <td style="padding: 8px 0; color: #111827;">${confName}</td>
          </tr>
          <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 8px 0; font-weight: bold; color: #4b5563;">MID:</td>
            <td style="padding: 8px 0; color: #111827;"><code>${confMid}</code></td>
          </tr>
          <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 8px 0; font-weight: bold; color: #4b5563;">Date:</td>
            <td style="padding: 8px 0; color: #111827;">${confDate}</td>
          </tr>
          <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 8px 0; font-weight: bold; color: #4b5563;">Pax:</td>
            <td style="padding: 8px 0; color: #111827;">${confPax} PAX</td>
          </tr>
          <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 8px 0; font-weight: bold; color: #4b5563;">Status:</td>
            <td style="padding: 8px 0; color: ${confStatus.toLowerCase() === 'approved' ? '#15803d' : '#b45309'}; font-weight: bold;">${confStatus.toUpperCase()}</td>
          </tr>
        </table>

        ${hasPdfAttachment ? `
          <div style="margin: 16px 0; padding: 12px 14px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px;">
            <strong style="color: #15803d; font-size: 13.5px;">📎 Kitchen Catering Production Sheet Attached</strong>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #166534;">
              The official single-page A4 Kitchen Catering Production Sheet for <strong>${confName}</strong> has been generated and attached to this email as a PDF document for kitchen prep and cooking.
            </p>
          </div>
        ` : ''}

        <p style="font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 10px; margin-top: 20px;">
          ${settings['email_signature'] || 'Catering Management System'}
        </p>
      </div>
    `;

    const mailPayload = {
      to: recipients.join(','),
      subject: subject,
      name: senderName,
      htmlBody: htmlBody
    };
    if (attachments.length > 0) {
      mailPayload.attachments = attachments;
    }
    MailApp.sendEmail(mailPayload);
  } catch (err) {
    console.error('Non-critical: sendConferenceAlert_ error:', err);
  }
}
