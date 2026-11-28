import pool from '../config/db.js';
import { sendBirthdayGreetingEmail } from './emailService.js';

// Ensure table exists
(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS birthday_wishes_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(100) NOT NULL,
        wish_year INT NOT NULL,
        sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_user_year (user_id, wish_year)
      )
    `);
  } catch (err) {
    console.error('Error initializing birthday_wishes_log table:', err.message);
  }
})();

/**
 * Check and send automated birthday greetings to active employees whose DOB matches today.
 * Timezone-aware (IST / Local date).
 */
export async function checkAndSendBirthdayGreetings() {
  try {
    const currentYear = new Date().getFullYear();

    // Query active users whose month & day match today
    const [celebrants] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.designation, u.dob
       FROM users u
       LEFT JOIN birthday_wishes_log b ON u.id = b.user_id AND b.wish_year = ?
       WHERE u.status = 'Active'
         AND u.email IS NOT NULL AND u.email != ''
         AND u.dob IS NOT NULL
         AND DATE_FORMAT(u.dob, '%m-%d') = DATE_FORMAT(CURDATE(), '%m-%d')
         AND b.id IS NULL`,
      [currentYear]
    );

    if (celebrants.length === 0) {
      return { sentCount: 0, message: 'No pending birthday greetings today.' };
    }

    let sentCount = 0;
    for (const person of celebrants) {
      try {
        const result = await sendBirthdayGreetingEmail({
          toEmail: person.email,
          employeeName: person.full_name,
          designation: person.designation
        });

        // sendEmail never throws: only log the wish as sent when delivery actually succeeded,
        // so a failed/unconfigured SMTP send is retried on the next run
        if (!result?.success) {
          console.error(`Birthday greeting not sent to ${person.email}:`, result?.error || result?.reason || 'unknown error');
          continue;
        }

        // Record log to prevent duplicate emails for the same year
        await pool.query(
          `INSERT INTO birthday_wishes_log (user_id, wish_year) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE sent_at = NOW()`,
          [person.id, currentYear]
        );

        sentCount++;
        console.log(`🎂 Birthday greetings dispatched to ${person.full_name} (${person.email})`);
      } catch (personErr) {
        console.error(`Error sending birthday greeting to ${person.email}:`, personErr.message);
      }
    }

    return { sentCount, message: `Dispatched ${sentCount} birthday greetings!` };
  } catch (err) {
    console.error('Error in birthday greetings service:', err.message);
    return { sentCount: 0, error: err.message };
  }
}
