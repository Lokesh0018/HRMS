import pool from '../config/db.js';
import { sendPendingOnboardingReminderEmail, getAdminHrNotificationRecipients } from './emailService.js';

/**
 * Calculates working days elapsed between startDate and endDate.
 * Excludes Saturdays (day 6) and Sundays (day 0).
 */
export function calculateWorkingDaysElapsed(startDate, endDate = new Date()) {
  const start = new Date(startDate);
  const end = new Date(endDate);

  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start >= end) {
    return 0;
  }

  let workingDays = 0;
  const current = new Date(start);

  // Advance by day
  while (current < end) {
    current.setDate(current.getDate() + 1);
    const dayOfWeek = current.getDay();
    // Exclude Saturday (6) and Sunday (0)
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      // Check if we are still within the end boundary
      if (current <= end || current.toDateString() === end.toDateString()) {
        workingDays++;
      }
    }
  }

  return workingDays;
}

/**
 * Scans for employees added but not onboarded after 3 working days,
 * and sends reminder emails to Admin/HR without duplicates.
 */
export async function checkAndDispatchPendingOnboardingReminders() {
  console.log('[ONBOARDING_MONITOR] Running 3-Working-Day Pending Onboarding Audit...');

  try {
    // 1. Fetch pending candidates whose reminder hasn't been sent
    const [pendingEmployees] = await pool.query(
      `SELECT id, full_name, email, role, employee_id, created_at, status, onboarding_reminder_sent_at 
       FROM users 
       WHERE status IN ('Registered', 'Pending') 
         AND onboarding_reminder_sent_at IS NULL`
    );

    if (pendingEmployees.length === 0) {
      console.log('[ONBOARDING_MONITOR] No pending candidates requiring reminder.');
      return { processedCount: 0, sentCount: 0 };
    }

    // 2. Fetch Admin and HR recipient emails
    const recipientEmails = await getAdminHrNotificationRecipients({
      roles: ['Admin', 'HR']
    });

    if (recipientEmails.length === 0) {
      console.log('[ONBOARDING_MONITOR] No active Admin/HR recipients configured.');
      return { processedCount: 0, sentCount: 0 };
    }

    const now = new Date();
    let sentCount = 0;

    for (const emp of pendingEmployees) {
      const addedDate = new Date(emp.created_at || now);
      const workingDays = calculateWorkingDaysElapsed(addedDate, now);

      if (workingDays >= 3) {
        console.log(`[ONBOARDING_MONITOR] Candidate ${emp.full_name} (${emp.role}) pending for ${workingDays} working days. Dispatching reminder...`);

        const addedDateStr = addedDate.toLocaleDateString('en-IN', {
          year: 'numeric',
          month: 'short',
          day: 'numeric'
        });

        // Dispatch Email Notification
        const result = await sendPendingOnboardingReminderEmail({
          recipientEmails,
          employeeName: emp.full_name,
          employeeEmail: emp.email,
          employeeRole: emp.role,
          employeeId: emp.employee_id,
          addedDateStr,
          workingDaysElapsed: workingDays
        });

        // sendEmail never throws: only mark as sent on real success so failures are retried next run
        if (!result?.success) {
          console.error(`[ONBOARDING_MONITOR] Reminder for ${emp.full_name} not sent:`, result?.error || result?.reason || 'unknown error');
          continue;
        }

        // Mark reminder as sent to prevent duplicate notifications
        await pool.query(
          'UPDATE users SET onboarding_reminder_sent_at = NOW() WHERE id = ?',
          [emp.id]
        );

        sentCount++;
      }
    }

    console.log(`[ONBOARDING_MONITOR] Audit complete. ${sentCount} reminders dispatched.`);
    return { processedCount: pendingEmployees.length, sentCount };

  } catch (err) {
    console.error('[ONBOARDING_MONITOR] Error during onboarding reminder check:', err);
    return { error: err.message };
  }
}

/**
 * Initializes recurring hourly background check for pending onboardings.
 */
export function startOnboardingReminderScheduler(intervalMs = 3600000) {
  // Run initial check 10 seconds after server startup
  setTimeout(() => {
    checkAndDispatchPendingOnboardingReminders();
  }, 10000);

  // Recurring hourly check
  return setInterval(() => {
    checkAndDispatchPendingOnboardingReminders();
  }, intervalMs);
}
