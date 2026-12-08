import fs from 'fs';
import path from 'path';
import prisma from './prisma.js';

const EMAIL_CONTROL_FILE = path.join(process.cwd(), 'data', 'email_control.json');
const TEMP_EMAIL_CONTROL_FILE = '/tmp/dealerdata_email_control.json';

function ensureDataDir() {
  const dir = path.dirname(EMAIL_CONTROL_FILE);
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (_) {}
  }
}

/**
 * Checks whether automated email sending is globally paused/disabled.
 * Does NOT affect scraping — scrapers continue running normally.
 */
export async function getAutoEmailState() {
  // 1. Environment variable override
  if (process.env.AUTO_EMAIL_ENABLED === 'false' || process.env.DISABLE_AUTO_EMAIL === 'true') {
    return {
      enabled: false,
      reason: 'Automated emails disabled via environment variable (AUTO_EMAIL_ENABLED=false)',
      updatedBy: 'system_env',
      updatedAt: new Date().toISOString(),
    };
  }

  // 2. Database record (authoritative across Next.js & cron scripts)
  try {
    const dbRecord = await prisma.scraperRunLog.findFirst({
      where: { runId: 'SYSTEM_EMAIL_CONTROL' },
      orderBy: { updatedAt: 'desc' },
    });
    if (dbRecord) {
      const enabled = dbRecord.status !== 'disabled';
      return {
        enabled,
        reason: enabled ? null : (dbRecord.errorMessage || 'Automated emails paused by admin'),
        updatedBy: dbRecord.dealerName || 'admin',
        updatedAt: dbRecord.updatedAt.toISOString(),
      };
    }
  } catch (_) {}

  // 3. Local file fallback
  for (const f of [EMAIL_CONTROL_FILE, TEMP_EMAIL_CONTROL_FILE]) {
    if (fs.existsSync(f)) {
      try {
        const data = JSON.parse(fs.readFileSync(f, 'utf-8'));
        if (typeof data?.enabled === 'boolean') {
          return {
            enabled: data.enabled,
            reason: data.enabled ? null : (data.reason || 'Automated emails paused by admin'),
            updatedBy: data.updatedBy || 'admin',
            updatedAt: data.updatedAt || new Date().toISOString(),
          };
        }
      } catch (_) {}
    }
  }

  return { enabled: true, reason: null, updatedBy: null, updatedAt: null };
}

/**
 * Enables or disables all automated emails globally (scraping continues unaffected).
 */
export async function setAutoEmailState(enabled, { reason = '', updatedBy = 'admin' } = {}) {
  ensureDataDir();
  const isEnabled = Boolean(enabled);
  const effectiveReason = isEnabled ? null : (reason || 'Automated emails paused by admin');
  const payload = {
    enabled: isEnabled,
    reason: effectiveReason,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };

  try {
    fs.writeFileSync(EMAIL_CONTROL_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  } catch (_) {}
  try {
    fs.writeFileSync(TEMP_EMAIL_CONTROL_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  } catch (_) {}

  try {
    const existing = await prisma.scraperRunLog.findFirst({
      where: { runId: 'SYSTEM_EMAIL_CONTROL' },
    });

    if (existing) {
      await prisma.scraperRunLog.update({
        where: { id: existing.id },
        data: {
          status: isEnabled ? 'active' : 'disabled',
          errorMessage: effectiveReason,
          dealerName: updatedBy,
          logOutput: `Automated emails ${isEnabled ? 'ENABLED' : 'PAUSED'} by ${updatedBy} at ${payload.updatedAt}`,
          updatedAt: new Date(),
        },
      });
    } else {
      await prisma.scraperRunLog.create({
        data: {
          runId: 'SYSTEM_EMAIL_CONTROL',
          mode: 'system',
          status: isEnabled ? 'active' : 'disabled',
          dealerName: updatedBy,
          errorMessage: effectiveReason,
          logOutput: `Automated emails ${isEnabled ? 'ENABLED' : 'PAUSED'} by ${updatedBy} at ${payload.updatedAt}`,
        },
      });
    }
  } catch (err) {
    console.warn('[EmailControl] DB sync warning:', err.message);
  }

  return payload;
}
