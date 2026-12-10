// Elementor Pro form widgets (as wp-mcp.mjs --content reads them) to form definitions of the EmDash
// forms plugin (@emdash-cms/plugin-forms): fields and steps, recipients, the confirmation email,
// the success message or redirect, the submit label and spam protection. What has no equal
// (Mailchimp and other integrations, reCAPTCHA, HTML fields) is returned in `notes`.

const TYPES = {
  text: 'text', email: 'email', textarea: 'textarea', url: 'url', tel: 'tel', number: 'number',
  date: 'date', time: 'text', password: 'text', select: 'select', radio: 'radio', checkbox: 'checkbox-group',
  acceptance: 'checkbox', upload: 'file', hidden: 'hidden',
};
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
// Elementor's "email field" shortcode: the submitter's address.
const FIELD_SHORTCODE = /\[field id=["']?([\w-]+)["']?\]/i;

const yes = (v) => v === true || v === 'true' || v === 'yes';
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const emails = (...values) => [...new Set(values.flatMap((v) => String(v ?? '').split(/[,;\s]+/)).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e)))];

export function fieldName(raw, used) {
  let name = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^[^a-zA-Z]+/, '');
  if (!name) name = 'field';
  let out = name;
  for (let n = 2; used.has(out); n += 1) out = `${name}_${n}`;
  used.add(out);
  return out;
}

function options(text) {
  return String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const [label, value] = line.split('|');
    return { label: label.trim(), value: (value ?? label).trim() };
  });
}

// Elementor's email body to plain text: [all-fields] and other shortcodes are dropped.
const body = (text) => String(text ?? '').replace(/\[all-fields\]/gi, '').replace(/\[[^\]]+\]/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();

export function elementorFormToEmdash(settings, { name, slug, origin }) {
  const s = settings ?? {};
  const notes = [];
  const used = new Set();
  const pages = [{ fields: [] }];
  for (const f of s.form_fields ?? []) {
    const type = f.field_type || 'text';
    if (type === 'step') {
      if (pages[pages.length - 1].fields.length) pages.push({ fields: [] });
      if (f.field_label) pages[pages.length - 1].title = clean(f.field_label);
      continue;
    }
    if (type === 'honeypot') continue;
    if (type === 'recaptcha' || type === 'recaptcha_v3') {
      notes.push('reCAPTCHA is not carried over: the form uses the honeypot; switch to Turnstile in the form settings for more');
      continue;
    }
    if (!TYPES[type]) {
      notes.push(`field "${clean(f.field_label) || f.custom_id}" (${type}) has no equal and is left out`);
      continue;
    }
    const field = {
      id: String(f._id || f.custom_id || `f${pages.flat().length}`),
      type: TYPES[type],
      label: clean(type === 'acceptance' ? f.acceptance_text || f.field_label : f.field_label) || clean(f.placeholder) || f.custom_id || type,
      name: fieldName(f.custom_id || f.field_label, used),
      required: yes(f.required),
      width: Number(f.width) && Number(f.width) <= 50 ? 'half' : 'full',
    };
    if (f.placeholder) field.placeholder = clean(f.placeholder);
    if (f.field_value && type !== 'acceptance') field.defaultValue = String(f.field_value);
    if (['select', 'radio', 'checkbox'].includes(type)) {
      field.options = options(f.field_options);
      if (!field.options.length) {
        notes.push(`field "${field.label}" has no options and is left out`);
        continue;
      }
      if (type === 'select' && yes(f.allow_multiple)) field.type = 'checkbox-group';
    }
    if (type === 'upload') {
      const validation = {};
      if (f.file_types) validation.accept = String(f.file_types).split(',').map((t) => `.${t.trim().replace(/^\./, '')}`).join(',');
      if (Number(f.file_sizes)) validation.maxFileSize = Number(f.file_sizes) * 1024 * 1024;
      if (Object.keys(validation).length) field.validation = validation;
    }
    if (type === 'time') notes.push(`field "${field.label}" was a time picker and is now a text field`);
    if (type === 'password') notes.push(`field "${field.label}" was a password field and is now a text field`);
    pages[pages.length - 1].fields.push(field);
  }
  const filled = pages.filter((p) => p.fields.length);
  if (!filled.length) return { definition: null, notes: [...notes, 'no fields EmDash can take'] };

  const actions = new Set(Array.isArray(s.submit_actions) ? s.submit_actions : ['email']);
  const notify = actions.has('email') ? emails(s.email_to, s.email_to_cc, s.email_to_bcc) : [];
  let autoresponder;
  if (actions.has('email2')) {
    // The second email goes to the submitter when its "to" is a field shortcode; otherwise it is
    // one more notification.
    const to = FIELD_SHORTCODE.exec(String(s.email_to_2 ?? ''));
    if (to) {
      const text = body(s.email_content_2);
      if (text && s.email_subject_2) autoresponder = { subject: clean(s.email_subject_2), body: text };
      else notes.push('the confirmation email to the submitter had only [all-fields] as its text: write one in the form settings');
    } else notify.push(...emails(s.email_to_2, s.email_to_cc_2, s.email_to_bcc_2).filter((e) => !notify.includes(e)));
  }
  let redirectUrl;
  if (actions.has('redirect') && s.redirect_to) {
    try {
      redirectUrl = new URL(String(s.redirect_to), origin).href;
    } catch {
      notes.push(`redirect "${s.redirect_to}" is not a URL and is left out`);
    }
  }
  const webhookUrl = actions.has('webhook') && /^https?:\/\//.test(String(s.webhooks ?? '')) ? String(s.webhooks) : undefined;
  for (const a of actions) {
    if (!['email', 'email2', 'redirect', 'webhook', 'save-to-database'].includes(a)) notes.push(`the "${a}" action has no equal: connect it through the form's webhook`);
  }
  if (actions.has('email') && !notify.length) notes.push('no valid notification address: add one in the form settings');

  const now = new Date().toISOString();
  const definition = {
    name,
    slug,
    pages: filled,
    settings: {
      confirmationMessage: clean(s.success_message) || 'Thank you for your submission.',
      ...(redirectUrl ? { redirectUrl } : {}),
      notifyEmails: notify,
      digestEnabled: false,
      digestHour: 9,
      ...(autoresponder ? { autoresponder } : {}),
      ...(webhookUrl ? { webhookUrl } : {}),
      retentionDays: 0,
      spamProtection: 'honeypot',
      submitLabel: clean(s.button_text) || 'Submit',
      ...(filled.length > 1 ? { nextLabel: clean(s.step_next_label) || 'Next', prevLabel: clean(s.step_previous_label) || 'Previous' } : {}),
    },
    status: 'active',
    submissionCount: 0,
    lastSubmissionAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return { definition, notes };
}
